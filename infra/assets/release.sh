#!/bin/bash
# TORQQ on-instance release script (run as root via SSM Run Command).
#
#   release.sh <bucket> <region>   download releases/current.tar.gz, build, switch, restart
#   release.sh --env-only <region> rewrite .env.prod from SSM and restart (e.g. new Mongo URI)
set -euo pipefail
export PATH="/opt/node/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export HOME=/root
PARAM_PREFIX=/torqq/prod
APP_ROOT=/opt/torqq
PM2="runuser -u torqq -- env PATH=$PATH PM2_HOME=/home/torqq/.pm2 pm2"

mkdir -p "$APP_ROOT/logs"
exec > >(tee -a "$APP_ROOT/logs/release.log") 2>&1
trap 'echo "[release] FAILED at line $LINENO: $BASH_COMMAND"' ERR

log() { echo "[release $(date -u +%H:%M:%S)] $*"; }

# Wait for cloud-init bootstrap on a fresh instance.
for _ in $(seq 1 120); do [ -f "$APP_ROOT/.bootstrapped" ] && break; sleep 10; done
[ -f "$APP_ROOT/.bootstrapped" ] || { echo "bootstrap never finished; see /var/log/torqq-bootstrap.log"; exit 1; }

write_env() {
  local dir=$1 region=$2 tmp
  tmp=$(mktemp)
  {
    echo "NODE_ENV='production'"
    echo "PORT='4000'"
    echo "TRUST_PROXY='2'"
    echo "LOG_DIR='$APP_ROOT/logs'"
    aws ssm get-parameters-by-path --region "$region" --path "$PARAM_PREFIX" --with-decryption \
      --query 'Parameters[*].[Name,Value]' --output text |
      while IFS=$'\t' read -r name value; do
        echo "${name##*/}='${value}'"
      done
  } > "$tmp"
  install -m 600 -o torqq -g torqq "$tmp" "$dir/.env.prod"
  rm -f "$tmp"
  log "wrote $dir/.env.prod ($(wc -l < "$dir/.env.prod") vars)"
}

restart_all() {
  $PM2 delete all >/dev/null 2>&1 || true
  $PM2 start "$APP_ROOT/ecosystem.config.js"
  $PM2 save
}

if [ "${1:-}" = "--env-only" ]; then
  REGION=${2:?region}
  write_env "$(readlink -f $APP_ROOT/current)" "$REGION"
  restart_all
  exit 0
fi

BUCKET=${1:?bucket}
REGION=${2:?region}
REL="$APP_ROOT/releases/$(date -u +%Y%m%d%H%M%S)"

log "downloading s3://$BUCKET/releases/current.tar.gz"
mkdir -p "$REL"
aws s3 cp --region "$REGION" "s3://$BUCKET/releases/current.tar.gz" /tmp/torqq-release.tgz --no-progress
tar --warning=no-unknown-keyword -xzf /tmp/torqq-release.tgz -C "$REL"
rm -f /tmp/torqq-release.tgz
chown -R torqq:torqq "$REL"

as_torqq() { runuser -u torqq -- env PATH="$PATH" HOME=/home/torqq NEXT_TELEMETRY_DISABLED=1 "$@"; }

log "installing backend deps"
# --ignore-scripts: skips the git-hook installer and mongodb-memory-server's
# ~100 MB mongod download (test-only).
(cd "$REL" && as_torqq npm install --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error)

CLIENT_URL=$(aws ssm get-parameter --region "$REGION" --name /torqq/prod/CLIENT_URL --query Parameter.Value --output text 2>/dev/null || true)
ADMIN_URL=$(aws ssm get-parameter  --region "$REGION" --name /torqq/prod/ADMIN_URL  --query Parameter.Value --output text 2>/dev/null || true)

for app in client admin; do
  log "building $app"
  (cd "$REL/$app" && as_torqq npm install --no-audit --no-fund --loglevel=error)
  # NEXT_PUBLIC_* variables are baked in at build time. Provide them here so
  # the compiled JS never falls back to the localhost:4000 hardcoded default.
  # We read the CloudFront URLs from SSM and pass them to the Next.js compiler.
  if [ "$app" = "client" ]; then
    (cd "$REL/$app" && as_torqq env NODE_OPTIONS=--max-old-space-size=1536 \
      "NEXT_PUBLIC_API_BASE_URL=${CLIENT_URL:+$CLIENT_URL/api/v1}" npm run build)
  else
    (cd "$REL/$app" && as_torqq env NODE_OPTIONS=--max-old-space-size=1536 \
      "NEXT_PUBLIC_API_URL=${ADMIN_URL:+$ADMIN_URL/api/v1}" npm run build)
  fi
done

write_env "$REL" "$REGION"

ln -sfn "$REL" "$APP_ROOT/current.new"
mv -T "$APP_ROOT/current.new" "$APP_ROOT/current"
log "switched current -> $REL"

restart_all
systemctl reload nginx

# Keep the 3 newest releases.
ls -1dt "$APP_ROOT"/releases/*/ | tail -n +4 | xargs -r rm -rf

sleep 8
$PM2 ls
for port in 4000 3000 8000; do
  code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/" || true)
  log "port $port -> HTTP $code"
done
log "release done"
