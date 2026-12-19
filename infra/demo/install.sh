#!/usr/bin/env bash
# Public demo (ADR 0019): sets up CivicDesk on a fresh Ubuntu server (8 GB RAM, ports 80 and 443 open).
#
#   git clone https://github.com/DannyUreche/civic-desk.git && cd civic-desk
#   sudo infra/demo/install.sh [host-name]
#
# Without a host name the demo gets civicdesk.<public-ip-with-dashes>.sslip.io, a free name that resolves
# to the IP written in it. With your own domain, point its DNS A record at the server first.
# Safe to run again: an existing .env is kept, the images are rebuilt and the data is reset.
set -euo pipefail
cd "$(dirname "$0")/../.."
repo=$(pwd)

if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root (sudo)." >&2
  exit 1
fi

if ! command -v docker > /dev/null; then
  echo "Installing Docker..."
  curl -fsSL https://get.docker.com | sh
fi

if [ ! -f .env ]; then
  if [ $# -ge 1 ]; then
    host=$1
  else
    ip=$(curl -4 -fsS https://api.ipify.org)
    host="civicdesk.${ip//./-}.sslip.io"
  fi
  echo "Writing .env for https://${host} (random secrets)..."
  # Readable by root only from the first byte: it holds every secret of the demo.
  previous_umask=$(umask)
  umask 077
  while IFS= read -r line; do
    if [[ $line =~ ^DEMO_USER_PASSWORD= ]]; then
      # Shown on the home page: short and readable. Only the shared demo accounts use it.
      echo "DEMO_USER_PASSWORD=demo-$(openssl rand -hex 3)"
    elif [[ $line =~ ^([A-Z_]+)=change-me ]]; then
      echo "${BASH_REMATCH[1]}=$(openssl rand -hex 24)"
    else
      echo "$line"
    fi
  done < .env.example > .env
  cat >> .env << EOF

# --- Public demo (written by infra/demo/install.sh) ---
DEMO_ADMIN_PASSWORD=$(openssl rand -hex 16)
DEMO_PUBLIC_URL=https://${host}
DEMO_SITE_ADDRESS=${host}
DEMO_HTTP_PORT=80
DEMO_HTTPS_PORT=443
EOF
  chmod 600 .env
  umask "$previous_umask"
fi

echo "Building the images (first time: about 10 minutes)..."
docker compose -f docker-compose.yml -f docker-compose.demo.yml --profile app build

infra/demo/reset.sh

cat > /etc/cron.d/civicdesk-demo << EOF
# CivicDesk public demo: wipe and seed the data every night (ADR 0019).
0 3 * * * root ${repo}/infra/demo/reset.sh >> /var/log/civicdesk-demo-reset.log 2>&1
EOF

url=$(grep '^DEMO_PUBLIC_URL=' .env | cut -d= -f2-)
echo
echo "Demo ready: ${url}"
echo "Admin password (not shown on the site): see DEMO_ADMIN_PASSWORD in ${repo}/.env"
