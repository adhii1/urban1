# Shared helpers for deploy.sh / set-mongo-uri.sh (sourced, not executed).
export AWS_REGION=ap-south-1
export AWS_DEFAULT_REGION=ap-south-1
export AWS_PAGER=""
STACK=TorqqStack
PARAM_PREFIX=/torqq/prod
INFRA_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_ROOT="$(cd "$INFRA_DIR/.." && pwd)"

stack_output() {
  aws cloudformation describe-stacks --stack-name "$STACK" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}

# Run a shell command on the instance via SSM and stream the result.
run_on_instance() {
  local instance_id=$1 cmd=$2 timeout=${3:-3600} cmd_id st
  echo "Waiting for $instance_id to register with SSM..."
  for _ in $(seq 1 60); do
    [ "$(aws ssm describe-instance-information --filters "Key=InstanceIds,Values=$instance_id" \
      --query 'InstanceInformationList[0].PingStatus' --output text 2>/dev/null)" = "Online" ] && break
    sleep 10
  done
  local params
  params=$(python3 -c 'import json,sys;print(json.dumps({"commands":[sys.argv[1]],"executionTimeout":[sys.argv[2]]}))' "$cmd" "$timeout")
  cmd_id=$(aws ssm send-command --instance-ids "$instance_id" --document-name AWS-RunShellScript \
    --timeout-seconds 600 --parameters "$params" \
    --comment "torqq" --query 'Command.CommandId' --output text)
  echo "SSM command $cmd_id: $cmd"
  while :; do
    sleep 15
    st=$(aws ssm get-command-invocation --command-id "$cmd_id" --instance-id "$instance_id" \
      --query Status --output text 2>/dev/null || echo Pending)
    case "$st" in
      Pending|InProgress|Delayed) printf '.';;
      *) echo; break;;
    esac
  done
  aws ssm get-command-invocation --command-id "$cmd_id" --instance-id "$instance_id" \
    --query '[StandardOutputContent,StandardErrorContent]' --output text | tail -60
  echo "Status: $st"
  [ "$st" = "Success" ]
}

# Shell snippet that refreshes server-side scripts/config from s3://<bucket>/ops/.
ops_sync_cmd() {
  local b=$1
  echo "aws s3 cp --region $AWS_REGION s3://$b/ops/release.sh /opt/torqq/bin/release.sh && chmod 755 /opt/torqq/bin/release.sh && aws s3 cp --region $AWS_REGION s3://$b/ops/mongo-install.sh /opt/torqq/bin/mongo-install.sh && chmod 755 /opt/torqq/bin/mongo-install.sh && aws s3 cp --region $AWS_REGION s3://$b/ops/create-admin.js /opt/torqq/bin/create-admin.js && aws s3 cp --region $AWS_REGION s3://$b/ops/sync-indexes.js /opt/torqq/bin/sync-indexes.js && aws s3 cp --region $AWS_REGION s3://$b/ops/ecosystem.config.js /opt/torqq/ecosystem.config.js && aws s3 cp --region $AWS_REGION s3://$b/ops/nginx.conf /etc/nginx/nginx.conf && nginx -t"
}
