# --- TORQQ instance bootstrap (runs once via cloud-init as root) -------------
set -euxo pipefail
exec > >(tee -a /var/log/torqq-bootstrap.log) 2>&1

NODE_MAJOR=22
PM2_VERSION=7.0.4

# 4 GB swap: two `next build`s on a 2 GB t3.small need the headroom.
if [ ! -f /swapfile ]; then
  dd if=/dev/zero of=/swapfile bs=1M count=4096
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

dnf install -y nginx tar gzip xz

# Node.js from the official release, checksum-verified.
if ! command -v node >/dev/null || ! node -v | grep -q "^v${NODE_MAJOR}\."; then
  cd /tmp
  BASE="https://nodejs.org/dist/latest-v${NODE_MAJOR}.x"
  curl -fsSLO "${BASE}/SHASUMS256.txt"
  TARBALL=$(grep -oE "node-v${NODE_MAJOR}\.[0-9]+\.[0-9]+-linux-x64\.tar\.xz" SHASUMS256.txt | head -1)
  curl -fsSLO "${BASE}/${TARBALL}"
  grep " ${TARBALL}\$" SHASUMS256.txt | sha256sum -c -
  rm -rf /opt/node && mkdir -p /opt/node
  tar -xJf "${TARBALL}" -C /opt/node --strip-components=1
  ln -sf /opt/node/bin/node /usr/bin/node
  ln -sf /opt/node/bin/npm /usr/bin/npm
  ln -sf /opt/node/bin/npx /usr/bin/npx
  rm -f "${TARBALL}" SHASUMS256.txt
fi

npm install -g "pm2@${PM2_VERSION}"
ln -sf /opt/node/bin/pm2 /usr/bin/pm2

id torqq >/dev/null 2>&1 || useradd --system --create-home --home-dir /home/torqq --shell /sbin/nologin torqq
mkdir -p /opt/torqq/releases /opt/torqq/logs
chown -R torqq:torqq /opt/torqq/releases /opt/torqq/logs

# pm2 resurrects saved processes on reboot.
env PATH="$PATH:/opt/node/bin" pm2 startup systemd -u torqq --hp /home/torqq

nginx -t
systemctl enable --now nginx

touch /opt/torqq/.bootstrapped
echo "TORQQ bootstrap complete"
