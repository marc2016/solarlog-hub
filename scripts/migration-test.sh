#!/bin/sh
# Runs solarlog-exporter 2 from its original compose file, then switches to the hub as
# described in docs/migration.md, and checks that settings and data are still there.
#   HUB_IMAGE  image under test (default solarlog-hub:test)
#   OLD_IMAGE  solarlog-exporter 2 (default ghcr.io/marc2016/solarlog-exporter:latest)
set -eu
cd "$(dirname "$0")/.."
ROOT=$PWD
export HUB_IMAGE="${HUB_IMAGE:-solarlog-hub:test}"
OLD_IMAGE="${OLD_IMAGE:-ghcr.io/marc2016/solarlog-exporter:latest}"
BASE=http://localhost:8080

WORK=$(mktemp -d)
cd "$WORK"
finish () {
  code=$?
  if [ $code -ne 0 ]; then echo "Migration test FAILED"; docker compose logs --tail 40 || true; fi
  docker compose down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$WORK"
  exit $code
}
trap finish EXIT

fail () { echo "$1"; exit 1; }
api () { # METHOD PATH [JSON]
  curl -sf -b cookies -c cookies -X "$1" -H "Origin: $BASE" -H 'Content-Type: application/json' \
    ${3:+-d "$3"} "$BASE$2"
}
login () {
  i=0
  until api POST /api/login '{"password":"ci-password"}'; do
    i=$((i + 1)); [ $i -le 60 ] || fail "login did not succeed"; sleep 1
  done
}
imported () {
  i=0
  while :; do
    status=$(api GET /api/status || true)
    case "$status" in
      *'"result":"success"'*) return ;;
      *'"result":"error"'*) fail "import failed: $status" ;;
    esac
    i=$((i + 1)); [ $i -le 60 ] || fail "no import result: $status"; sleep 1
  done
}
count () {
  docker compose exec -T influxdb influx query --org home --token ci-token --raw \
    'from(bucket:"solarlog") |> range(start: 2000-01-01T00:00:00Z) |> filter(fn: (r) => r.system == "Hausdach") |> group() |> count()' \
    | tr -d '\r' | awk -F, '/^,,[0-9]/ { print $NF }'
}

echo "1. solarlog-exporter with one installation"
cp "$ROOT/tests/migration/docker-compose.exporter.yml" docker-compose.yml
cat > .env <<EOF
ADMIN_PASSWORD=ci-password
INFLUXDB_PASSWORD=ci-password
INFLUXDB_TOKEN=ci-token
EOF
# Local override only for the test: image under test and Solar-Log files from a folder.
cat > docker-compose.override.yml <<EOF
services:
  solarlog-exporter:
    image: $OLD_IMAGE
    volumes: ["$ROOT/tests/assets:/solarlog:ro"]
EOF
docker compose up -d --quiet-pull
login
api POST /api/installations '{"name":"Hausdach","intervalSeconds":3600,"source":{"type":"local","directory":"/solarlog"}}' >/dev/null
imported
installations=$(api GET /api/installations)
before=$(count)
[ "${before:-0}" -gt 0 ] || fail "the exporter stored no data"

echo "2. switch to the hub"
cp docker-compose.yml docker-compose.exporter.yml
cp "$ROOT/examples/docker-compose.migration.yml" docker-compose.yml
sed -i 's/^  solarlog-exporter:/  solarlog-hub:/; /image:/d' docker-compose.override.yml
docker compose up -d --remove-orphans
rm -f cookies
login
imported
[ "$(api GET /api/installations)" = "$installations" ] || fail "installations differ: $(api GET /api/installations)"
databases=$(api GET /api/databases)
case "$databases" in
  *'"url":"http://influxdb:8086"'*'"secretsSet":["token"]'*) ;;
  *) fail "database not taken over: $databases" ;;
esac
after=$(count)
[ "$after" = "$before" ] || fail "expected $before field values, found $after"

echo "3. and back"
docker compose run --rm --no-deps solarlog-hub cp /data/config.v1.json /data/config.json
cp docker-compose.exporter.yml docker-compose.yml
sed -i "s#^  solarlog-hub:#  solarlog-exporter:\n    image: $OLD_IMAGE#" docker-compose.override.yml
docker compose up -d --remove-orphans
rm -f cookies
login
[ "$(api GET /api/installations)" = "$installations" ] || fail "installations differ after going back"

echo "Migration test passed ($after field values)"
