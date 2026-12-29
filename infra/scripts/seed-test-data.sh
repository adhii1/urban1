#!/bin/bash
# WIPES the TORQQ database and loads seeds/dummyData.js test accounts:
#   Admin 9000000001 / Driver 9000000002 / Customer 9000000003, all password123
# Testing only: anyone who knows these credentials can log in on the public URLs.
set -euo pipefail
source "$(dirname "$0")/lib.sh"

read -r -p "This deletes all data in the deployed database. Type 'wipe' to continue: " ok
[ "$ok" = "wipe" ] || { echo "Aborted."; exit 1; }

BUCKET=$(stack_output ReleaseBucketName)
aws s3 cp "$INFRA_DIR/assets/" "s3://$BUCKET/ops/" --recursive --exclude 'bootstrap.sh' --no-progress >/dev/null

run_on_instance "$(stack_output InstanceId)" "$(ops_sync_cmd "$BUCKET") && cd /opt/torqq/current && runuser -u torqq -- bash -c 'set -a; . ./.env.prod; set +a; node seeds/dummyData.js && node /opt/torqq/bin/sync-indexes.js'" 300
