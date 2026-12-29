import * as fs from 'fs';
import * as path from 'path';
import { CfnOutput, Duration, RemovalPolicy, Stack, StackProps } from 'aws-cdk-lib';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import { Construct } from 'constructs';

/** SSM path the instance reads its environment from (see assets/release.sh). */
export const PARAM_PREFIX = '/torqq/prod';

/**
 * One EC2 instance runs everything behind nginx:
 *   backend  (Express + Socket.IO, also serves customer + driver static frontends) :4000
 *   client   (Next.js customer/driver/corporate app)                                :3000
 *   admin    (Next.js admin app)                                                    :8000
 *
 * Three CloudFront distributions point at the same origin. Each one stamps an
 * X-Torqq-App header that nginx uses to pick the upstream for page requests;
 * /api/* and /socket.io/* always go to the backend, so every app talks to the
 * API same-origin (no CORS, no hardcoded API URL).
 */
export class TorqqStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    // --- Network: public subnets only, no NAT gateway (saves ~$35/mo) ---------
    const vpc = new ec2.Vpc(this, 'Vpc', {
      maxAzs: 2,
      natGateways: 0,
      subnetConfiguration: [{ name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 }],
    });

    // Only CloudFront edge servers can reach port 80. No SSH: use SSM Session Manager.
    const cfPrefixListId: string =
      this.node.tryGetContext('cfPrefixListId') ??
      ec2.PrefixList.fromLookup(this, 'CloudFrontOriginFacing', {
        prefixListName: 'com.amazonaws.global.cloudfront.origin-facing',
      }).prefixListId;

    const sg = new ec2.SecurityGroup(this, 'InstanceSg', {
      vpc,
      description: 'TORQQ app server - HTTP from CloudFront only',
      allowAllOutbound: true,
    });
    sg.addIngressRule(ec2.Peer.prefixList(cfPrefixListId), ec2.Port.tcp(80), 'CloudFront origin-facing');

    // --- Release bucket: deploy.sh uploads app tarballs here -----------------
    const releaseBucket = new s3.Bucket(this, 'ReleaseBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      lifecycleRules: [{ prefix: 'releases/archive/', expiration: Duration.days(14) }],
    });

    // --- Instance ------------------------------------------------------------
    const role = new iam.Role(this, 'InstanceRole', {
      assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('AmazonSSMManagedInstanceCore')],
    });
    releaseBucket.grantRead(role);
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParametersByPath', 'ssm:GetParameter', 'ssm:GetParameters'],
        resources: [
          `arn:aws:ssm:${this.region}:${this.account}:parameter${PARAM_PREFIX}`,
          `arn:aws:ssm:${this.region}:${this.account}:parameter${PARAM_PREFIX}/*`,
        ],
      }),
    );

    const assetsDir = path.join(__dirname, '..', 'assets');
    const userData = ec2.UserData.forLinux();
    // Ship the on-instance scripts inline so bootstrap needs nothing from S3.
    const embed = (file: string, dest: string, mode: string) => {
      const body = fs.readFileSync(path.join(assetsDir, file), 'utf8');
      userData.addCommands(
        `mkdir -p "$(dirname ${dest})"`,
        `cat > ${dest} <<'TORQQ_EOF'\n${body}\nTORQQ_EOF`,
        `chmod ${mode} ${dest}`,
      );
    };
    embed('nginx.conf', '/etc/nginx/nginx.conf', '644');
    embed('ecosystem.config.js', '/opt/torqq/ecosystem.config.js', '644');
    embed('release.sh', '/opt/torqq/bin/release.sh', '755');
    embed('mongo-install.sh', '/opt/torqq/bin/mongo-install.sh', '755');
    embed('create-admin.js', '/opt/torqq/bin/create-admin.js', '644');
    userData.addCommands('/opt/torqq/bin/mongo-install.sh');
    userData.addCommands(fs.readFileSync(path.join(assetsDir, 'bootstrap.sh'), 'utf8'));

    const instance = new ec2.Instance(this, 'AppServer', {
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
      // 4 GB: three Node processes + MongoDB (1 GB WiredTiger cache).
      instanceType: ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.MEDIUM),
      machineImage: ec2.MachineImage.latestAmazonLinux2023(),
      securityGroup: sg,
      role,
      userData,
      requireImdsv2: true,
      associatePublicIpAddress: true,
      blockDevices: [
        {
          deviceName: '/dev/xvda',
          volume: ec2.BlockDeviceVolume.ebs(30, { volumeType: ec2.EbsDeviceVolumeType.GP3, encrypted: true }),
        },
      ],
    });

    // --- CloudFront ----------------------------------------------------------
    const makeDistribution = (id: string, app: string, comment: string) => {
      const origin = new origins.HttpOrigin(instance.instancePublicDnsName, {
        protocolPolicy: cloudfront.OriginProtocolPolicy.HTTP_ONLY,
        customHeaders: { 'X-Torqq-App': app },
        readTimeout: Duration.seconds(60),
        keepaliveTimeout: Duration.seconds(60),
      });
      // Dynamic app + API + WebSocket: nothing cached, every header/cookie/query forwarded.
      const dynamic: cloudfront.BehaviorOptions = {
        origin,
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
        cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER,
        compress: true,
      };
      return new cloudfront.Distribution(this, id, {
        comment,
        defaultBehavior: dynamic,
        additionalBehaviors: {
          // Next.js build assets are content-hashed, safe to cache at the edge.
          '/_next/static/*': {
            origin,
            viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
            cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
            compress: true,
          },
        },
        priceClass: cloudfront.PriceClass.PRICE_CLASS_200, // includes India edges
        httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      });
    };

    const mainDist = makeDistribution('MainDistribution', 'main', 'TORQQ customer + driver web + API');
    const clientDist = makeDistribution('ClientDistribution', 'client', 'TORQQ client (Next.js)');
    const adminDist = makeDistribution('AdminDistribution', 'admin', 'TORQQ admin (Next.js)');

    const url = (d: cloudfront.Distribution) => `https://${d.distributionDomainName}`;

    // Non-secret env the instance needs. Secrets (JWT, Mongo) are SecureStrings
    // created by scripts/deploy.sh so they never appear in the template.
    new ssm.StringParameter(this, 'ClientUrlParam', {
      parameterName: `${PARAM_PREFIX}/CLIENT_URL`,
      stringValue: url(clientDist),
    });
    new ssm.StringParameter(this, 'AdminUrlParam', {
      parameterName: `${PARAM_PREFIX}/ADMIN_URL`,
      stringValue: url(adminDist),
    });
    new ssm.StringParameter(this, 'CorsExtraParam', {
      parameterName: `${PARAM_PREFIX}/CORS_EXTRA_ORIGINS`,
      stringValue: url(mainDist),
    });

    new CfnOutput(this, 'MainUrl', { value: url(mainDist), description: 'Customer web (/), driver web (/driver), API (/api/v1)' });
    new CfnOutput(this, 'ClientUrl', { value: url(clientDist), description: 'Next.js client app' });
    new CfnOutput(this, 'AdminUrl', { value: url(adminDist), description: 'Next.js admin app' });
    new CfnOutput(this, 'InstanceId', { value: instance.instanceId });
    new CfnOutput(this, 'ReleaseBucketName', { value: releaseBucket.bucketName });
  }
}
