#!/bin/sh
# Starts InfluxDB 2 and the hub image (PROD_IMAGE, default: built from this
# checkout), waits for the first import of tests/assets and checks the stored data.
set -u
cd "$(dirname "$0")/.." || exit 1

RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'
PROJECT=solarlog-hub-ci
PORT=${TEST_PORT:-18080}
BASE="http://localhost:$PORT"
COMPOSE="docker compose -p $PROJECT -f docker-compose.test.yml"
# Field values written for tests/assets on a first import:
# solarlog_min 858, solarlog_min_strings 572, solarlog_day 32.
EXPECTED_VALUES=1462

fail () {
  printf "${RED}Tests failed:${NC} %s\n" "$1"
  $COMPOSE logs
  $COMPOSE down -v >/dev/null 2>&1
  exit 1
}

$COMPOSE down -v >/dev/null 2>&1
if [ -z "${PROD_IMAGE:-}" ]; then
  docker build -t solarlog-hub:test . || fail "docker build"
fi
$COMPOSE up -d || fail "docker compose up"

# Log in (the API checks the Origin header on POST requests).
COOKIES=$(mktemp)
i=0
until curl -sf -c "$COOKIES" -H "Origin: $BASE" -H 'Content-Type: application/json' \
  -d '{"password":"ci"}' "$BASE/api/login" >/dev/null; do
  i=$((i + 1)); [ $i -gt 60 ] && fail "login did not succeed"
  sleep 2
done

# Wait for the first import.
i=0
while :; do
  STATUS=$(curl -sf -b "$COOKIES" "$BASE/api/status" || true)
  case "$STATUS" in
    *'"result":"success"'*) break ;;
    *'"result":"error"'*) fail "import failed: $STATUS" ;;
  esac
  i=$((i + 1)); [ $i -gt 60 ] && fail "no import result: $STATUS"
  sleep 2
done
rm -f "$COOKIES"

COUNT=$($COMPOSE exec -T influxdb influx query --org ci --token ci-token --raw \
  'from(bucket:"solarlog") |> range(start: 2000-01-01T00:00:00Z) |> filter(fn: (r) => r.system == "PV-Anlage") |> group() |> count()' \
  | tr -d '\r' | awk -F, '/^,,[0-9]/ { print $NF }')
[ "$COUNT" = "$EXPECTED_VALUES" ] || fail "expected $EXPECTED_VALUES field values, found '$COUNT'"

$COMPOSE down -v >/dev/null 2>&1
printf "${GREEN}Tests passed${NC} (%s field values)\n" "$COUNT"
