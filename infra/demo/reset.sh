#!/usr/bin/env bash
# Public demo (ADR 0019): wipes the demo data, starts the stack and seeds it again.
# Run every night by cron (see install.sh); safe to run by hand. The images are not rebuilt.
# Caddy's certificates (volume caddy-data) are kept: Let's Encrypt limits how often it issues them.
set -euo pipefail
cd "$(dirname "$0")/../.."

compose=(docker compose -f docker-compose.yml -f docker-compose.demo.yml --profile app --profile seed)

echo "$(date -Is) reset started"
"${compose[@]}" down --remove-orphans
for volume in postgres-data rabbitmq-data minio-data; do
  docker volume rm -f "civicdesk-demo_${volume}" > /dev/null
done
# The seed service has its own profile, so `up` starts only the application.
docker compose -f docker-compose.yml -f docker-compose.demo.yml --profile app up -d --wait
"${compose[@]}" run --rm demo-seed
echo "$(date -Is) reset done"
