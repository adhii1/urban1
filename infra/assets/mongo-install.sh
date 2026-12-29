#!/bin/bash
# Install MongoDB 8.0 on Amazon Linux 2023 as a single-node replica set (rs0)
# bound to localhost. A replica set is required: the backend uses transactions
# (BundleMatchingEngine, shuttleLifecycleService), which standalone mongod rejects.
# Idempotent: safe to run again.
set -euo pipefail
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

cat > /etc/yum.repos.d/mongodb-org-8.0.repo <<'EOF'
[mongodb-org-8.0]
name=MongoDB Repository
baseurl=https://repo.mongodb.org/yum/amazon/2023/mongodb-org/8.0/x86_64/
gpgcheck=1
enabled=1
gpgkey=https://pgp.mongodb.com/server-8.0.asc
EOF

# mongosh-shared-openssl3 avoids the openssl 1.1 conflict on AL2023.
rpm -q mongodb-org-server >/dev/null 2>&1 || dnf install -y mongodb-org-server mongodb-mongosh-shared-openssl3

cat > /etc/mongod.conf.new <<'EOF'
storage:
  dbPath: /var/lib/mongo
  wiredTiger:
    engineConfig:
      cacheSizeGB: 1
systemLog:
  destination: file
  logAppend: true
  path: /var/log/mongodb/mongod.log
net:
  port: 27017
  bindIp: 127.0.0.1
replication:
  replSetName: rs0
processManagement:
  timeZoneInfo: /usr/share/zoneinfo
EOF
cp /etc/mongod.conf.new /etc/mongod.conf

systemctl enable mongod
# Restart only when the config changed or mongod isn't running, so redeploys
# don't bounce the database.
if ! cmp -s /etc/mongod.conf.new /etc/mongod.conf.applied 2>/dev/null || ! systemctl is-active --quiet mongod; then
  systemctl restart mongod
  cp /etc/mongod.conf.new /etc/mongod.conf.applied
fi

for _ in $(seq 1 30); do mongosh --quiet --eval 'db.runCommand({ping:1}).ok' >/dev/null 2>&1 && break; sleep 2; done

mongosh --quiet --eval '
  try { rs.status(); print("replica set already initiated"); }
  catch (e) { rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "127.0.0.1:27017" }] }); print("replica set initiated"); }
'
for _ in $(seq 1 30); do
  [ "$(mongosh --quiet --eval 'db.hello().isWritablePrimary')" = "true" ] && break
  sleep 2
done
echo "mongod: $(mongosh --quiet --eval 'db.version()') primary=$(mongosh --quiet --eval 'db.hello().isWritablePrimary')"
