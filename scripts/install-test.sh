#!/bin/sh
# Runs install.sh against real containers: switch from solarlog-exporter 2 and back,
# a hub that does not start, switch from the Python version, refusal of InfluxDB 1,
# several exporters in one file, weather exporters, new installation and update.
#   HUB_IMAGE     image under test (default solarlog-hub:test)
#   OLD_IMAGE     solarlog-exporter 2 (default ghcr.io/marc2016/solarlog-exporter:latest)
#   PYTHON_IMAGE  Python version (default chrishrb/solarlog-exporter:latest)
set -eu
cd "$(dirname "$0")/.."
ROOT=$PWD
export HUB_IMAGE="${HUB_IMAGE:-solarlog-hub:test}"
export HUB_SOURCE="file://$ROOT"
OLD_IMAGE="${OLD_IMAGE:-ghcr.io/marc2016/solarlog-exporter:latest}"
PYTHON_IMAGE="${PYTHON_IMAGE:-chrishrb/solarlog-exporter:latest}"
PORT=${TEST_PORT:-18081}
BASE=http://localhost:$PORT

WORK=$(mktemp -d)
finish () {
  code=$?
  if [ $code -ne 0 ]; then echo "Install script test FAILED"; cat "$WORK/out" 2>/dev/null || true; fi
  for dir in "$WORK"/hubtest-*/; do
    cd "$dir" && docker compose --profile "*" down -v --remove-orphans >/dev/null 2>&1 || true
  done
  docker rm -f hubtest-remote >/dev/null 2>&1 || true
  docker rmi hubtest/open-meteo-exporter:1 >/dev/null 2>&1 || true
  # shellcheck disable=SC2046 # a list of ids
  docker network rm $(docker network ls -q --filter name=hubtest-) >/dev/null 2>&1 || true
  # InfluxDB leaves files of its own user in the bind mount.
  cd / && docker run --rm -v "$WORK:/work" --entrypoint sh influxdb:2 -c "rm -rf /work/*" >/dev/null 2>&1; rm -rf "$WORK"
  exit $code
}
trap finish EXIT

fail () { echo "$1"; exit 1; }
folder () { mkdir "$WORK/hubtest-$1"; cd "$WORK/hubtest-$1"; }
# One argument per line of input
run_script () { printf '%s\n' "$@" | sh "$ROOT/install.sh" > "$WORK/out" 2>&1; }
shows () { grep -qF -- "$1" "$WORK/out" || fail "output lacks: $1"; }
api () { # METHOD PATH [JSON]
  curl -sf -b "$WORK/cookies" -c "$WORK/cookies" -X "$1" -H "Origin: $BASE" \
    -H 'Content-Type: application/json' ${3:+-d "$3"} "$BASE$2"
}
login () {
  rm -f "$WORK/cookies"
  i=0
  until api POST /api/login "{\"password\":\"$1\"}" >/dev/null; do
    i=$((i + 1)); [ $i -le 60 ] || fail "login did not succeed"; sleep 1
  done
}
no_secrets () { if grep -qF -e ci-token -e ci-password "$WORK/out"; then fail "output shows a secret"; fi; }

echo "1. solarlog-exporter 2 in an adapted compose file"
folder exporter
sed -e "s#image: .*solarlog-exporter.*#image: $OLD_IMAGE#" -e "s/8080:8080/$PORT:8080/" \
  -e "s#- exporter-data:/data#&\n      - $ROOT/tests/assets:/solarlog:ro#" \
  "$ROOT/tests/migration/docker-compose.exporter.yml" > docker-compose.yml
sed -i 's/^services:/services:\n  extra:\n    image: influxdb:2\n    entrypoint: ["sleep", "3600"]/' docker-compose.yml
printf 'ADMIN_PASSWORD=ci-password\nINFLUXDB_PASSWORD=ci-password\nINFLUXDB_TOKEN=ci-token' > .env
cp docker-compose.yml original.yml
docker compose up -d
login ci-password
api POST /api/installations '{"name":"Hausdach","intervalSeconds":3600,"source":{"type":"local","directory":"/solarlog"}}' >/dev/null
installations=$(api GET /api/installations)
others=$(docker compose ps -q influxdb extra)

echo "   listed, and unchanged without consent"
run_script 1 n 0
shows "Solarlog Exporter 2, läuft"; shows "Hausdach (Ordner)"; shows "InfluxDB 2, läuft"
no_secrets
cmp -s docker-compose.yml original.yml || fail "compose file changed without consent"

echo "   switch"
run_script 1 j 0
shows "Solarlog Hub läuft."; no_secrets
login ci-password
[ "$(api GET /api/installations)" = "$installations" ] || fail "installations differ after the switch"
api GET /api/databases | grep -q '"url":"http://influxdb:8086"' || fail "database not taken over"
[ "$(docker compose ps -q influxdb extra)" = "$others" ] || fail "other services were touched"
[ "$(diff original.yml docker-compose.yml | grep -c '^>')" = 1 ] || fail "more than the image changed"

echo "   update and back"
run_script 1 2 j 0
shows "Schon auf dem neuesten Stand."; shows "Der Exporter ist wieder gestartet."
cmp -s docker-compose.yml original.yml || fail "compose file differs after going back"
login ci-password
[ "$(api GET /api/installations)" = "$installations" ] || fail "installations differ after going back"

echo "   a hub that does not start"
printf 'FROM %s\nCMD ["false"]\n' "$HUB_IMAGE" | docker build -q -t solarlog-hub:broken - >/dev/null
HUB_IMAGE=solarlog-hub:broken HUB_WAIT=6 run_script 1 j j 0
shows "Der Hub ist nicht gestartet."; shows "Der Exporter ist wieder gestartet."
cmp -s docker-compose.yml original.yml || fail "compose file differs after the failed start"
login ci-password
[ "$(api GET /api/installations)" = "$installations" ] || fail "installations differ after the failed start"
docker compose down -v >/dev/null 2>&1

echo "2. Python version with InfluxDB 2"
folder python
cat > docker-compose.yml <<END
services:
  influxdb:
    image: influxdb:2
    environment:
      DOCKER_INFLUXDB_INIT_MODE: setup
      DOCKER_INFLUXDB_INIT_USERNAME: ci
      DOCKER_INFLUXDB_INIT_PASSWORD: ci-password
      DOCKER_INFLUXDB_INIT_ORG: ci
      DOCKER_INFLUXDB_INIT_BUCKET: solarlog
      DOCKER_INFLUXDB_INIT_ADMIN_TOKEN: ci-token
  exporter:
    image: $PYTHON_IMAGE
    restart: unless-stopped
    env_file: .env
END
cp docker-compose.yml original.yml
cat > .env <<END
SOLAR_LOG_NAME="Scheune"
FTP_HOST=192.0.2.1
FTP_USERNAME=solar
FTP_PASSWORD=ci-password
FTP_DIRECTORY=/
INFLUXDB_HOST=influxdb
INFLUXDB_ORG=ci
INFLUXDB_BUCKET=solarlog
INFLUXDB_TOKEN=ci-token
END
docker compose up -d
run_script 1 j "$PORT" 'pa$$ "wort' 0
shows "Solarlog Exporter, Python-Version"; shows "Scheune (FTP 192.0.2.1)"; shows "Solarlog Hub läuft."
no_secrets
login 'pa$$ \"wort'
api GET /api/installations | grep -q '"name":"Scheune"' || fail "installation not taken over"
api GET /api/databases | grep -q '"url":"http://influxdb:8086"' || fail "database not taken over"
run_script 2 j 0
shows "Der Exporter ist wieder gestartet."
cmp -s docker-compose.yml original.yml || fail "compose file differs after going back"
[ ! -e docker-compose.override.yml ] || fail "override left behind"
docker compose down -v >/dev/null 2>&1

echo "3. Python version with InfluxDB 1 is refused"
folder influx1
printf 'services:\n  influxdb:\n    image: influxdb:1.8.4\n  exporter:\n    image: %s\n    environment:\n      - INFLUXDB_HOST=influxdb\n' \
  "$PYTHON_IMAGE" > docker-compose.yml
cp docker-compose.yml original.yml
run_script 1 0
shows "Der Exporter schreibt in eine InfluxDB 1."
cmp -s docker-compose.yml original.yml || fail "compose file changed"

echo "4. several exporters next to other services"
folder many
cat > docker-compose.yml <<END
x-exporter: &exporter
  image: $PYTHON_IMAGE
  restart: always
  networks: [solar]
services:
  influxdb:
    image: influxdb:latest
    networks: [solar]
    volumes: ["./influx:/var/lib/influxdb2"]
    environment:
      DOCKER_INFLUXDB_INIT_MODE: setup
      DOCKER_INFLUXDB_INIT_USERNAME: ci
      DOCKER_INFLUXDB_INIT_PASSWORD: ci-password
      DOCKER_INFLUXDB_INIT_ORG: ci
      DOCKER_INFLUXDB_INIT_BUCKET: solarlog
      DOCKER_INFLUXDB_INIT_ADMIN_TOKEN: ci-token
  weather:
    image: influxdb:2
    entrypoint: ["sleep", "3600"]
END
for plant in Heggeweg Hemsack Werkstatt; do
  cat >> docker-compose.yml <<END
  exporter-$plant:
    <<: *exporter
    environment:
      - SOLAR_LOG_NAME=$plant
      - FTP_HOST=192.0.2.1
      - FTP_USERNAME=$plant
      - FTP_PASSWORD=ci-password\$\$1
      - FTP_DIRECTORY=/$plant
      - INFLUXDB_HOST=http://influxdb
      - INFLUXDB_ORG=ci
      - INFLUXDB_BUCKET=solarlog
      - INFLUXDB_TOKEN=ci-token
END
done
printf 'networks:\n  solar:\n' >> docker-compose.yml
cp docker-compose.yml original.yml

echo "   nothing created yet"
run_script 0
shows "keine Container"; shows "influx, nicht vorhanden"; shows "Hemsack (FTP 192.0.2.1)"
shows "http://influxdb / ci / solarlog"
no_secrets

echo "   switch and back without any container"
run_script 1 j "$PORT" ci-password 2 j 0
shows "Achtung: influxdb läuft nicht"; shows "Solarlog Hub läuft mit 3 Anlagen."; shows "Vorher lief kein Exporter"
no_secrets

echo "   switch"
docker compose up -d
others=$(docker compose ps -q influxdb weather)
run_script 1 j "$PORT" 0
shows "Solarlog Hub läuft mit 3 Anlagen."; no_secrets
cmp -s docker-compose.yml original.yml || fail "compose file changed"
[ "$(docker compose ps -q influxdb weather)" = "$others" ] || fail "other services were touched"
[ -z "$(docker compose --profile exporter-alt ps -aq exporter-Heggeweg)" ] || fail "an exporter is left"
login ci-password
api GET /api/installations | grep -q '"username":"Werkstatt".*"directory":"/Werkstatt"' || fail "FTP access not taken over"
# shellcheck disable=SC2016 # a literal $
docker compose exec -T solarlog-hub cat /data/config.json | grep -qF '"ci-password$1"' || fail "password with $ is wrong"
id=$(api GET /api/databases | sed 's/.*"id":"\([^"]*\)".*/\1/')
docker compose exec -T solarlog-hub node -e 'fetch("http://influxdb:8086/ping").then(() => process.exit(0), () => process.exit(1))' ||
  fail "hub cannot reach InfluxDB"
[ -n "$id" ] || fail "database not taken over"

echo "   back, and again"
run_script 2 j 0
shows "Die Exporter sind wieder gestartet."
[ ! -e docker-compose.override.yml ] || fail "override left behind"
[ "$(docker compose ps -q | wc -l)" = 5 ] || fail "not all containers are back"
run_script 1 j "$PORT" 0
shows "Solarlog Hub läuft mit 3 Anlagen."
docker compose --profile exporter-alt down -v >/dev/null 2>&1

echo "   InfluxDB data that is not on this machine"
folder moved
sed -e 's#"./influx:#"influxdata:#' -e '/DOCKER_INFLUXDB_INIT/d' -e '/DOCKER_INFLUXDB_INIT_MODE/d' \
  -e 's/^    environment:$/    environment:\n      UNUSED: "1"/' ../hubtest-many/original.yml |
  sed '/^  exporter-/,$ s/^      UNUSED: "1"$//' > docker-compose.yml
printf 'volumes:\n  influxdata:\n    driver: local\n    driver_opts: { type: none, o: bind, device: /nowhere/influx }\n' >> docker-compose.yml
cp docker-compose.yml original.yml
run_script 1 0
shows "Ordner /nowhere/influx, nicht vorhanden"; shows "Die Daten von influxdb fehlen auf diesem Rechner"
[ ! -e docker-compose.override.yml ] || fail "changed although data is missing"

echo "   setup copied to a new machine, exporters write to an address"
folder copied
mkdir data
docker run -d --name hubtest-remote -p 18086:8086 -e DOCKER_INFLUXDB_INIT_MODE=setup -e DOCKER_INFLUXDB_INIT_USERNAME=ci \
  -e DOCKER_INFLUXDB_INIT_PASSWORD=ci-password -e DOCKER_INFLUXDB_INIT_ORG=ci -e DOCKER_INFLUXDB_INIT_BUCKET=solarlog \
  -e DOCKER_INFLUXDB_INIT_ADMIN_TOKEN=ci-token -v "$PWD/data:/var/lib/influxdb2" influxdb:2 >/dev/null
# The address of this machine in Docker's default network, reachable from every container
remote=$(docker network inspect -f '{{range .IPAM.Config}}{{.Gateway}} {{end}}' bridge | cut -d' ' -f1)
cat > docker-compose.yml <<END
services:
  influxdb:
    image: influxdb:latest
    volumes: ["influxdata:/var/lib/influxdb2"]
END
for plant in Heggeweg Hemsack; do
  printf '  exporter-%s:\n    image: %s\n    env_file: [%s.env]\n' "$plant" "$PYTHON_IMAGE" "$plant" >> docker-compose.yml
  cat > $plant.env <<END
SOLAR_LOG_NAME="$plant"
VERBOSE=true # comment
INFLUXDB_HOST="http://$remote"
INFLUXDB_PORT=18086
INFLUXDB_ORG=ci
INFLUXDB_BUCKET=solarlog
INFLUXDB_TOKEN="ci-token"
FTP_HOST=192.0.2.1
FTP_PASSWORD=ci-password
FTP_DIRECTORY=./$plant/
END
done
printf 'volumes:\n  influxdata:\n    driver_opts:\n      type: none\n      o: bind\n      device: /volume2/docker/data\n' >> docker-compose.yml
i=0
until curl -sf --noproxy "*" "http://$remote:18086/health" | grep -q pass; do i=$((i + 1)); [ $i -le 60 ] || fail "InfluxDB did not start"; sleep 1; done

echo "   keep that database"
run_script 1 1 j "$PORT" ci-password 2 j 0
shows "http://$remote:18086: dieser Rechner, InfluxDB 2."; shows "Solarlog Hub läuft mit 2 Anlagen."
shows "Der alte Stand ist wiederhergestellt."; no_secrets
[ -z "$(docker compose ps -aq influxdb)" ] || fail "the unused InfluxDB was started"
docker volume rm hubtest-copied_hub-data >/dev/null

shows "Token, Organisation ci und Bucket solarlog gelten dort."

echo "   that database has a new address"
sed -i "s#http://$remote#http://192.0.2.9#" ./*.env
cat >> docker-compose.yml.new <<END
$(sed '/^volumes:/,$d' docker-compose.yml)
  weather:
    image: influxdb:2
    env_file: [Hemsack.env]
$(sed -n '/^volumes:/,$p' docker-compose.yml)
END
mv docker-compose.yml.new docker-compose.yml
run_script 1 2 localhost 192.0.2.8:8086 "$remote" j "$PORT" 0
shows "Unter http://192.0.2.8:8086 antwortet keine InfluxDB."; shows "Unter http://$remote:18086 antwortet InfluxDB 2."
shows "bei ihnen änderst: weather"; shows "Solarlog Hub läuft mit 2 Anlagen."; no_secrets
login ci-password
api GET /api/databases | grep -qF "\"url\":\"http://$remote:18086\"" || fail "hub does not use the new address"
run_script 2 j 0
docker volume rm hubtest-copied_hub-data >/dev/null

echo "   that database is a container on this machine, reached by its port"
run_script 1 4 j "$PORT" 0
shows "erreichbar über Port 18086"; shows "Solarlog Hub läuft mit 2 Anlagen."; no_secrets
login ci-password
api GET /api/databases | grep -qF '"url":"http://host.docker.internal:18086"' || fail "hub does not use the published port"
run_script 2 j 0
docker volume rm hubtest-copied_hub-data >/dev/null

echo "   a container that is a different InfluxDB"
sed -i 's/ci-token/other-token/' ./*.env
run_script 1 4 n 0
shows "Das Token der Exporter gilt dort nicht."; shows "Nichts geändert."
sed -i 's/other-token/ci-token/; s/BUCKET=solarlog/BUCKET=missing/' ./*.env
run_script 1 4 n 0
shows "Bucket missing gibt es dort nicht"
sed -i 's/BUCKET=missing/BUCKET=solarlog/' ./*.env

echo "   no address range left for a new Docker network"
docker network rm hubtest-copied_default >/dev/null 2>&1 || true
i=0
while docker network create "hubtest-fill-$i" >/dev/null 2>&1; do i=$((i + 1)); [ $i -lt 300 ] || fail "networks do not run out"; done
run_script 1 4 j "$PORT" 2 j 0
shows "Das neue Netzwerk bekommt fest 10.231."; shows "Solarlog Hub läuft mit 2 Anlagen."
docker network rm hubtest-copied_default >/dev/null 2>&1 || true
docker volume rm hubtest-copied_hub-data >/dev/null
cp docker-compose.yml without-subnet.yml
printf 'networks:\n  default:\n    ipam:\n      config:\n        - subnet: 10.231.77.0/24\n' >> docker-compose.yml
run_script 1 4 j "$PORT" 2 j 0
shows "Solarlog Hub läuft mit 2 Anlagen."
mv without-subnet.yml docker-compose.yml
docker network rm hubtest-copied_default >/dev/null 2>&1 || true
docker volume rm hubtest-copied_hub-data >/dev/null
folder new-full
run_script 1 j "$PORT" ci-password 0
shows "Das neue Netzwerk bekommt fest 10.231."; shows "Solarlog Hub läuft."
docker compose down -v >/dev/null 2>&1
cd ../hubtest-copied
# shellcheck disable=SC2046 # a list of ids
docker network rm $(docker network ls -q --filter name=hubtest-fill-) >/dev/null

echo "   or by its network"
docker rm -f hubtest-remote >/dev/null
docker network create hubtest-net >/dev/null
docker run -d --name hubtest-remote --network hubtest-net -v "$PWD/data:/var/lib/influxdb2" influxdb:2 >/dev/null
i=0
until docker exec hubtest-remote influx ping >/dev/null 2>&1; do i=$((i + 1)); [ $i -le 60 ] || fail "InfluxDB did not start"; sleep 1; done
run_script 1 4 j "$PORT" 2 j 0
shows "Token, Organisation ci und Bucket solarlog gelten dort."; shows "Solarlog Hub läuft mit 2 Anlagen."; no_secrets
docker volume rm hubtest-copied_hub-data >/dev/null

echo "   use the copied database"
docker rm -f hubtest-remote >/dev/null
docker network rm hubtest-net >/dev/null
run_script 1 1 1 3 2 j 1 3 j "$PORT" 0
shows "http://192.0.2.9:18086: anderer Rechner"; shows "Unter http://192.0.2.9:18086 antwortet keine InfluxDB."; shows "Die Daten von influxdb fehlen auf diesem Rechner"
shows "/volume2/docker/data -> $PWD/data"; shows "Pfade angepasst."; shows "Solarlog Hub läuft mit 2 Anlagen."
no_secrets
login ci-password
api GET /api/databases | grep -q '"url":"http://influxdb:8086"' || fail "hub does not use the copied database"
docker compose down -v >/dev/null 2>&1

echo "5. weather exporters move into the hub"
folder weather
docker tag influxdb:2 hubtest/open-meteo-exporter:1
cat > docker-compose.yml <<END
services:
  influxdb:
    image: influxdb:2
    environment:
      DOCKER_INFLUXDB_INIT_MODE: setup
      DOCKER_INFLUXDB_INIT_USERNAME: ci
      DOCKER_INFLUXDB_INIT_PASSWORD: ci-password
      DOCKER_INFLUXDB_INIT_ORG: ci
      DOCKER_INFLUXDB_INIT_BUCKET: solarlog
      DOCKER_INFLUXDB_INIT_ADMIN_TOKEN: ci-token
END
for plant in Heggeweg Hemsack; do
  cat >> docker-compose.yml <<END
  solarlog-exporter-$plant:
    image: $PYTHON_IMAGE
    restart: always
    environment: { SOLAR_LOG_NAME: "Dach $plant", FTP_HOST: 192.0.2.1, FTP_DIRECTORY: /, INFLUXDB_HOST: influxdb,
      INFLUXDB_ORG: ci, INFLUXDB_BUCKET: solarlog, INFLUXDB_TOKEN: ci-token }
END
done
for plant in Heggeweg Hemsack mdi; do
  cat >> docker-compose.yml <<END
  open-meteo-exporter-$plant:
    image: hubtest/open-meteo-exporter:1
    entrypoint: ["sleep", "3600"]
    restart: always
    env_file: [$plant.env]
END
  cat > $plant.env <<END
SYSTEM_NAME="dach $plant"
OPEN_METEO_LATITUDE=51.538
OPEN_METEO_LONGITUDE="7.6897"
OPEN_METEO_INFLUXDB_MEASUREMENT="wetter"
INFLUXDB_TOKEN=ci-token
END
done
sed -i 's/^SYSTEM_NAME=.*/SYSTEM_NAME=anders/' Hemsack.env
cp docker-compose.yml original.yml
docker compose up -d
run_script 1 j "$PORT" ci-password 4 n 0
shows "Solarlog Hub läuft mit 2 Anlagen."; shows "Nichts geändert."
[ "$(docker compose ps -q | wc -l)" = 5 ] || fail "weather exporters stopped without consent"

run_script 4 j 0
shows "open-meteo-exporter-Heggeweg: Dach Heggeweg"; shows "open-meteo-exporter-Hemsack: Dach Hemsack"
shows "Nicht übernommen: open-meteo-exporter-mdi, keine passende Anlage im Hub, Koordinaten 51.538, 7.6897"
shows "Das Wetter holt jetzt der Hub."; no_secrets
cmp -s docker-compose.yml original.yml || fail "compose file changed"
login ci-password
[ "$(api GET /api/installations | grep -o '"latitude":51.538,"longitude":7.6897' | wc -l)" = 2 ] || fail "locations not taken over"
api GET /api/installations | grep -qF '"weather":{"measurement":"wetter","system":"anders"}' || fail "names of the weather not taken over"
[ -z "$(docker compose --profile exporter-alt ps -aq open-meteo-exporter-Heggeweg)" ] || fail "a weather exporter is left"
[ -n "$(docker compose ps -q open-meteo-exporter-mdi)" ] || fail "the exporter without a plant was stopped"

echo "   back"
run_script 2 j 0
shows "Die Open-Meteo-Exporter sind wieder gestartet."; shows "Die Exporter sind wieder gestartet."
[ ! -e docker-compose.override.yml ] || fail "override left behind"
[ "$(docker compose ps -q | wc -l)" = 6 ] || fail "not all containers are back"
docker compose down -v >/dev/null 2>&1

echo "6. new installation"
folder new
run_script 1 j "$PORT" ci-password 0
shows "Solarlog Hub läuft."
login ci-password
api GET /api/databases | grep -q '"url":"http://influxdb:8086"' || fail "database not set up"
[ "$(stat -c %a .env)" = 600 ] || fail ".env is readable by others"

echo "Install script test passed"
