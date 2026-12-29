#!/bin/bash
# Deploy TORQQ to AWS (ap-south-1).
#
#   ./scripts/deploy.sh             infra (CDK) + app release
#   ./scripts/deploy.sh --app-only  just push the current code to the instance
#
# Optional: MONGODB_URI=... ./scripts/deploy.sh   sets the Mongo URI on the way.
set -euo pipefail
source "$(dirname "$0")/lib.sh"

aws sts get-caller-identity --query '[Account,Arn]' --output text \
  || { echo "No AWS credentials. Run: aws login"; exit 1; }
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
[ "$ACCOUNT" = "075820824782" ] || { echo "Wrong AWS account: $ACCOUNT (expected 075820824782)"; exit 1; }

cd "$INFRA_DIR"
[ -d node_modules ] || npm install --no-audit --no-fund

if [ "${1:-}" != "--app-only" ]; then
  if ! aws cloudformation describe-stacks --stack-name CDKToolkit >/dev/null 2>&1; then
    npx cdk bootstrap "aws://$ACCOUNT/$AWS_REGION"
  fi
  npx cdk deploy "$STACK" --require-approval never --outputs-file cdk-outputs.json
fi

# Secrets live only in SSM SecureString, never in the template or the repo.
put_secret_if_missing() {
  local name="$PARAM_PREFIX/$1" value=$2
  if ! aws ssm get-parameter --name "$name" >/dev/null 2>&1; then
    aws ssm put-parameter --name "$name" --type SecureString --value "$value" >/dev/null
    echo "created $name"
  fi
}
put_secret_if_missing JWT_SECRET "$(openssl rand -hex 48)"
put_secret_if_missing REFRESH_SECRET "$(openssl rand -hex 48)"
if [ -n "${MONGODB_URI:-}" ]; then
  aws ssm put-parameter --name "$PARAM_PREFIX/MONGODB_URI" --type SecureString --value "$MONGODB_URI" --overwrite >/dev/null
  echo "set $PARAM_PREFIX/MONGODB_URI"
else
  # Default: the MongoDB replica set running on the instance itself.
  put_secret_if_missing MONGODB_URI "mongodb://127.0.0.1:27017/torqq?replicaSet=rs0"
fi

BUCKET=$(stack_output ReleaseBucketName)
INSTANCE_ID=$(stack_output InstanceId)

# Package the repo (source only; the instance installs deps and builds).
mkdir -p "$INFRA_DIR/build"
TARBALL="$INFRA_DIR/build/release.tar.gz"
echo "Packaging $REPO_ROOT"
COPYFILE_DISABLE=1 tar --no-xattrs --no-mac-metadata -czf "$TARBALL" -C "$REPO_ROOT" \
  --exclude='node_modules' --exclude='.next' --exclude='.git' --exclude='.kiro' \
  --exclude='.agents' --exclude='./infra' --exclude='.env' --exclude='.env.*' \
  --exclude='wallet-receipt-*.json' --exclude='*.zip' --exclude='./logs' \
  --exclude='./db_data' \
  --exclude='.DS_Store' --exclude='./admin frontend' --exclude='./backend' \
  .
echo "Release size: $(du -h "$TARBALL" | cut -f1)"

aws s3 cp "$TARBALL" "s3://$BUCKET/releases/archive/$(date -u +%Y%m%d%H%M%S).tar.gz" --no-progress
aws s3 cp "$TARBALL" "s3://$BUCKET/releases/current.tar.gz" --no-progress
# Server-side scripts/config travel with every release so fixes don't need a new instance.
aws s3 cp "$INFRA_DIR/assets/" "s3://$BUCKET/ops/" --recursive --exclude 'bootstrap.sh' --no-progress

run_on_instance "$INSTANCE_ID" "$(ops_sync_cmd "$BUCKET") && /opt/torqq/bin/mongo-install.sh && /opt/torqq/bin/release.sh $BUCKET $AWS_REGION && cd /opt/torqq/current && runuser -u torqq -- env NODE_ENV=production /opt/node/bin/node /opt/torqq/bin/sync-indexes.js && runuser -u torqq -- env NODE_ENV=production /opt/node/bin/node /opt/torqq/bin/create-admin.js" 3600

echo
echo "Customer web + driver web + API : $(stack_output MainUrl)   (driver at /driver)"
echo "Client (Next.js)                : $(stack_output ClientUrl)"
echo "Admin (Next.js)                 : $(stack_output AdminUrl)"
