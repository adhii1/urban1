#!/bin/bash
# Store the MongoDB connection string in SSM (SecureString) and restart the apps.
#
#   ./scripts/set-mongo-uri.sh                 prompts (input hidden)
#   ./scripts/set-mongo-uri.sh 'mongodb+srv://user:pass@cluster/torqq?...'
set -euo pipefail
source "$(dirname "$0")/lib.sh"

URI=${1:-}
if [ -z "$URI" ]; then
  read -r -s -p "MongoDB URI: " URI; echo
fi
case "$URI" in mongodb://*|mongodb+srv://*) ;; *) echo "Not a mongodb:// or mongodb+srv:// URI"; exit 1;; esac

aws ssm put-parameter --name "$PARAM_PREFIX/MONGODB_URI" --type SecureString --value "$URI" --overwrite >/dev/null
echo "Saved $PARAM_PREFIX/MONGODB_URI"

run_on_instance "$(stack_output InstanceId)" "/opt/torqq/bin/release.sh --env-only $AWS_REGION" 300
echo "Health: $(curl -s "$(stack_output MainUrl)/api/v1/health")"
