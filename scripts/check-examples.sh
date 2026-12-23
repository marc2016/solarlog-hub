#!/bin/sh
# Checks that every compose example is valid with a filled-in .env.example.
set -eu
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
cd "$(dirname "$0")/.."
sed 's/^\([A-Z_]*\)=$/\1=example-value/' .env.example > "$WORK/.env"
cp docker-compose.yml examples/*.yml "$WORK"
cd "$WORK"
docker compose config -q
docker compose -f docker-compose.yml -f docker-compose.grafana.yml config -q
docker compose -f docker-compose.existing-influxdb.yml config -q
docker compose -f docker-compose.migration.yml config -q
echo "Compose examples are valid"
