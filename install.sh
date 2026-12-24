#!/bin/sh
# Installs Solarlog Hub or switches an existing solarlog-exporter to it.
# Run it in the folder that holds (or shall hold) the compose file:
#   curl -fO https://raw.githubusercontent.com/marc2016/solarlog-hub/main/install.sh
#   sh install.sh
# It brings itself up to date on every start. HUB_UPDATE=no keeps the present version.
#
# It never deletes volumes or stored data, and copies every file it changes to
# solarlog-hub-sicherung/ first. Specification: openspec/specs/install-script/spec.md
#
# Settings for tests:
#   HUB_IMAGE   image to install
#   HUB_SOURCE  base URL of this script and the compose files
#   HUB_WAIT    seconds to wait for the hub to start
set -u
umask 077

HUB_IMAGE=${HUB_IMAGE:-ghcr.io/marc2016/solarlog-hub:latest}
HUB_SOURCE=${HUB_SOURCE:-https://raw.githubusercontent.com/marc2016/solarlog-hub/main}
GUIDE=https://github.com/marc2016/solarlog-hub/blob/main/docs/migration.md
HUB_WAIT=${HUB_WAIT:-90}
BACKUPS=solarlog-hub-sicherung
OVERRIDE=docker-compose.override.yml
MARKER="# Angelegt von install.sh (Solarlog Hub)"

if [ -t 1 ]; then
  BOLD=$(printf '\033[1m'); RED=$(printf '\033[31m'); GREEN=$(printf '\033[32m'); OFF=$(printf '\033[0m')
else
  BOLD=; RED=; GREEN=; OFF=
fi

say () { printf '%s\n' "$*"; }
title () { printf '\n%s%s%s\n' "$BOLD" "$*" "$OFF"; }
ok () { printf '%s✓%s %s\n' "$GREEN" "$OFF" "$*"; }
error () { printf '%sFehler:%s %s\n' "$RED" "$OFF" "$*" >&2; }
die () { error "$*"; exit 1; }

# --- Input -----------------------------------------------------------------------

# ask TEXT [DEFAULT]: sets ANSWER
ask () {
  printf '%s%s: ' "$1" "${2:+ [$2]}"
  IFS= read -r ANSWER || { say; die "Keine Eingabe, abgebrochen."; }
  [ -n "$ANSWER" ] || ANSWER=${2:-}
}

confirm () {
  ask "$1 (j/n)" n
  case $ANSWER in [jJyY]*) return 0 ;; esac
  say "Nichts geändert."
  return 1
}

ask_port () {
  while :; do
    ask "Port der Weboberfläche" 8080
    case $ANSWER in
      *[!0-9]* | ??????*) ;;
      *) [ "$ANSWER" -ge 1 ] && [ "$ANSWER" -le 65535 ] && return ;;
    esac
    say "Bitte eine Zahl von 1 bis 65535 eingeben."
  done
}

restore_echo () { stty echo 2>/dev/null; }

# Sets ANSWER to a password that can be written to .env in single quotes.
ask_password () {
  while :; do
    if [ -t 0 ]; then
      trap 'restore_echo; exit 130' INT TERM
      stty -echo
    fi
    ask "Passwort für die Weboberfläche (leer: eines erzeugen)"
    if [ -t 0 ]; then restore_echo; trap - INT TERM; say; fi
    case $ANSWER in
      *\'* | *\\*) say "Bitte ohne ' und \\ eingeben." ;;
      "")
        ANSWER=$(random_hex 8)
        say "Erzeugtes Passwort: $ANSWER (steht auch in der .env)"
        return ;;
      *) return ;;
    esac
  done
}

random_hex () { od -An -tx1 -N"$1" /dev/urandom | tr -d ' \n'; }

# --- Files -----------------------------------------------------------------------

# Last value of KEY in .env, without surrounding quotes.
dotenv_get () {
  [ -f .env ] || return 0
  sed -n "s/^$1=//p" .env | tail -n 1 | tr -d '\r' | sed "s/^'\(.*\)'\$/\1/; s/^\"\(.*\)\"\$/\1/"
}

# dotenv_set KEY VALUE: replaces or appends the line.
dotenv_set () {
  [ -f .env ] || : > .env
  tmp=$(mktemp) || return 1
  grep -v "^$1=" .env > "$tmp"
  printf "%s='%s'\n" "$1" "$2" >> "$tmp" && cat "$tmp" > .env
  code=$?
  rm -f "$tmp"
  return $code
}

# backup_files KIND: copies compose file, override and .env, sets BACKUP
backup_files () {
  BACKUP=$BACKUPS/$1-$(date +%Y%m%d-%H%M%S)
  mkdir -p "$BACKUP" || return 1
  for f in "$COMPOSE_NAME" "$OVERRIDE" .env; do
    if [ -f "$f" ]; then cp -p "$f" "$BACKUP/$f" || return 1; fi
  done
  ok "Dateien gesichert in $BACKUP"
}

# Brings compose file and override back to the state in a backup.
restore_files () {
  cat "$1/$COMPOSE_NAME" > "$COMPOSE_NAME" || return 1
  if own_override; then rm -f "$OVERRIDE"; fi
}

own_override () { [ -f "$OVERRIDE" ] && grep -qF "$MARKER" "$OVERRIDE"; }

last_switch_backup () {
  for d in "$BACKUPS"/umstieg-*/; do
    [ -f "$d$COMPOSE_NAME" ] && printf '%s\n' "${d%/}"
  done | tail -n 1
}

download () { # PATH TARGET
  if command -v curl >/dev/null 2>&1; then curl -fsSL --connect-timeout 10 -m 60 -o "$2" "$HUB_SOURCE/$1"
  elif command -v wget >/dev/null 2>&1; then wget -q -T 10 -O "$2" "$HUB_SOURCE/$1"
  else error "curl oder wget wird gebraucht."; return 1; fi
}

# --- Detection -------------------------------------------------------------------
# Everything about services is read from `docker compose config`, which resolves
# variables, overrides and short notations. It holds secrets, so it is never shown.

# "service image" per line
service_images () {
  printf '%s\n' "$CONFIG" | awk '
    /^[^ ]/ { s = ($0 == "services:") }
    s && /^  [^ ].*:$/ { name = $1; sub(/:$/, "", name); image = "-"; order[++n] = name; images[name] = image }
    s && /^    image: / { images[name] = $2 }
    END { for (i = 1; i <= n; i++) print order[i], images[order[i]] }'
}

service_block () {
  printf '%s\n' "$CONFIG" | awk -v want="$1:" '
    /^[^ ]/ { s = ($0 == "services:") }
    s && /^  [^ ]/ { on = ($1 == want) }
    s && on'
}

# env_of SERVICE KEY: value of an environment variable. Compose writes $ as $$.
env_of () {
  service_block "$1" | sed -n "s/^      $2: //p" | head -n 1 |
    sed "s/^\"\(.*\)\"\$/\1/; s/^'\(.*\)'\$/\1/; s/[$][$]/$/g"
}

service_env () { env_of "$SERVICE" "$1"; }

# Exporters, one per line, that can be moved into a hub: only those with an FTP access ever imported.
usable_exporters () {
  for name in $EXPORTERS; do
    if [ -n "$(env_of "$name" FTP_HOST)" ] && [ -n "$(env_of "$name" FTP_DIRECTORY)" ]; then echo "$name"; fi
  done
}

weather_exporters () { service_images | sed -n 's/ [^ ]*open[-_]meteo[-_]exporter[^ ]*$//p'; }

plant_name () { name_=$(env_of "$1" SOLAR_LOG_NAME); echo "${name_:-PV-Anlage}"; }

# "address / organisation / bucket" an exporter writes to, without credentials
influx_target () {
  url=$(env_of "$1" INFLUXDB_HOST | sed 's#^\([a-z]*://\)[^/@]*@#\1#')
  org=$(env_of "$1" INFLUXDB_ORG)
  bucket=$(env_of "$1" INFLUXDB_BUCKET)
  echo "${url:-?} / ${org:-?} / ${bucket:-?}"
}

# Service of this compose file that an exporter writes to, or nothing
influx_service () {
  host=$(env_of "$1" INFLUXDB_HOST | sed 's#^[a-z]*://##; s#[:/].*##')
  if [ -n "$host" ]; then service_images | cut -d' ' -f1 | grep -xF -- "$host"; fi
}

# Address an exporter writes to, as http://host:port without credentials
influx_url () {
  env_of "$1" INFLUXDB_HOST | sed 's#^\([a-z]*://\)[^/@]*@#\1#; s#/*$##' | {
    read -r url
    [ -n "$url" ] || return 0
    case $url in http://* | https://*) ;; *) url=http://$url ;; esac
    port=$(env_of "$1" INFLUXDB_PORT)
    case ${url#*://} in *:*) ;; *) url=$url:${port:-8086} ;; esac
    echo "$url"
  }
}

is_this_machine () { # HOST
  case $1 in localhost | 127.* | host.docker.internal | "$(hostname)") return 0 ;; esac
  { hostname -I || ip -o addr | awk '{ sub(/\/.*/, "", $4); print $4 }'; } 2>/dev/null | tr ' ' '\n' | grep -qxF -- "$1"
}

# Version of the InfluxDB at an address, or nothing when none answers
influx_version_at () {
  if command -v curl >/dev/null 2>&1; then curl -s -m 5 --noproxy "*" "$1/health"; else wget -qO- -T 5 -Y off "$1/health"; fi 2>/dev/null |
    sed -n 's/.*"version": *"v\{0,1\}\([^"]*\)".*/\1/p'
}

influx_services () { service_images | sed -n 's/ [^ ]*influxdb[^ ]*$//p'; }

# InfluxDB service of this file that publishes PORT on this machine
influx_service_on_port () {
  for name in $(influx_services); do
    if service_block "$name" | grep -qE "^        published: \"?$1\"?\$"; then echo "$name"; return; fi
  done
}

# Folders of named volumes that are missing, while a folder of that name lies here:
# the setup was copied from another machine. Prints the old paths.
moved_folders () {
  printf '%s\n' "$CONFIG" | sed -n 's#^      device: \(/.*\)$#\1#p' | while IFS= read -r device; do
    if [ ! -d "$device" ] && [ -d "$PWD/${device##*/}" ]; then printf '%s\n' "$device"; fi
  done
}

# Where an InfluxDB service keeps its data, and whether something is there
influx_storage () {
  mount=$(service_block "$1" | awk '
    /^      - type: / { type = $3; source = "" }
    /^        source: / { sub(/^        source: /, ""); source = $0 }
    /^        target: \/var\/lib\/influxdb/ { print type, source; exit }')
  source=${mount#* }
  # A named volume can stand for a folder (driver_opts with a device).
  device=
  case $mount in volume*)
    device=$(printf '%s\n' "$CONFIG" | awk -v key="  $source:" '
      /^[^ ]/ { v = ($0 == "volumes:") }
      v && /^  [^ ]/ { on = ($0 == key) }
      v && on && /^      device: \// { sub(/^      device: /, ""); print }') ;;
  esac
  if [ -n "$device" ]; then mount="bind $device"; source=$device; fi
  case $mount in
    "") echo "kein Speicherort eingebunden, die Daten liegen nur im Container" ;;
    bind*)
      if [ ! -d "$source" ]; then echo "Ordner $source, nicht vorhanden"
      elif [ -r "$source" ] && [ -z "$(ls -A "$source")" ]; then echo "Ordner $source, leer"
      else echo "Ordner $source, vorhanden"; fi ;;
    *)
      volume=$(printf '%s\n' "$CONFIG" | awk -v key="  $source:" '
        /^[^ ]/ { v = ($0 == "volumes:") }
        v && /^  [^ ]/ { on = ($0 == key) }
        v && on && /^    name: / { print $2 }')
      if docker volume inspect "${volume:-$source}" >/dev/null 2>&1; then echo "Volume ${volume:-$source}, vorhanden"
      else echo "Volume ${volume:-$source}, nicht vorhanden"; fi ;;
  esac
}

has_data_mount () { service_block "$SERVICE" | grep -q '^        target: /data$'; }

compose () { docker compose "$@" </dev/null; }

container_id () { compose ps -aq "$1" 2>/dev/null | head -n 1; }

container_state () {
  id=$(container_id "$1")
  [ -n "$id" ] || { echo "nicht angelegt"; return; }
  case $(docker inspect -f '{{.State.Status}}' "$id" 2>/dev/null) in
    running) echo "läuft" ;;
    restarting) echo "startet immer wieder neu" ;;
    *) echo "gestoppt" ;;
  esac
}

# Name and source of each plant, from the config of a running exporter 2 or hub. No secrets.
plants () {
  compose exec -T "$SERVICE" node -e '
    const c = JSON.parse(require("fs").readFileSync((process.env.DATA_DIR || "/data") + "/config.json", "utf8"));
    const kinds = { ftp: "FTP", http: "Webseite", local: "Ordner" };
    for (const i of c.installations)
      console.log((i.name + " (" + (kinds[i.source.type] ?? i.source.type) + (i.source.type === "ftp" ? " " + i.source.host : "") + ")").replace(/\p{Cc}/gu, ""));
  ' 2>/dev/null
}

is_node_image () {
  docker image inspect -f '{{json .Config.Cmd}}' "$1" 2>/dev/null | grep -q 'dist/main.js'
}

# Sets COMPOSE_NAME, CONFIG, PROJECT, SERVICE, IMAGE and
# KIND: empty (no compose file), other, several, pythons, exporter2, python, hub
# EXPORTERS lists the services when KIND is pythons
detect () {
  COMPOSE_NAME=; CONFIG=; PROJECT=; SERVICE=; IMAGE=; EXPORTERS=; KIND=empty
  for f in compose.yaml compose.yml docker-compose.yml docker-compose.yaml; do
    if [ -f "$f" ]; then COMPOSE_NAME=$f; break; fi
  done
  [ -n "$COMPOSE_NAME" ] || return 0

  errors=$(mktemp) || exit 1
  if ! CONFIG=$(compose config 2>"$errors"); then
    cat "$errors" >&2; rm -f "$errors"
    die "Docker kann $COMPOSE_NAME nicht lesen. Behebe den Fehler oben und starte das Skript neu."
  fi
  rm -f "$errors"
  PROJECT=$(printf '%s\n' "$CONFIG" | sed -n 's/^name: //p' | tr -d '"')

  found=$(service_images | grep -E '[^ ]+ .*solarlog[-_](exporter|hub)')
  case $(printf '%s' "$found" | grep -c .) in
    0) KIND=other; return ;;
    1) ;;
    *)
      EXPORTERS=$(printf '%s\n' "$found" | cut -d' ' -f1)
      KIND=pythons
      # Version 2 and the hub hold several plants themselves, so mixing them needs a person.
      while read -r name image; do
        case $image in *solarlog[-_]hub*) KIND=several ;; esac
        if [ -n "$(env_of "$name" ADMIN_PASSWORD)" ] || is_node_image "$image"; then KIND=several; fi
      done <<END
$found
END
      return ;;
  esac
  SERVICE=${found%% *}
  IMAGE=${found#* }
  case $IMAGE in
    *solarlog-hub* | *solarlog_hub*) KIND=hub ;;
    *chrishrb/*) KIND=python ;;
    *)
      # Both generations share an image name, so look inside, or at the settings if it is not here.
      if docker image inspect "$IMAGE" >/dev/null 2>&1; then
        if is_node_image "$IMAGE"; then KIND=exporter2; else KIND=python; fi
      elif [ -n "$(service_env ADMIN_PASSWORD)" ] && has_data_mount; then KIND=exporter2
      else KIND=python; fi ;;
  esac
}

show_detected () {
  title "Erkannt in $PWD"
  if [ -n "$COMPOSE_NAME" ]; then
    say "  Compose-Datei: $COMPOSE_NAME"
    for f in compose.override.yaml compose.override.yml docker-compose.override.yml docker-compose.override.yaml; do
      if [ -f "$f" ]; then say "  Ergänzung:     $f"; fi
    done
  else
    say "  Compose-Datei: keine"
  fi
  if [ -f .env ]; then
    # Names only, the values are secret.
    say "  .env mit:      $(sed -n 's/^\([A-Za-z_][A-Za-z_0-9]*\)=..*/\1/p' .env | tr '\n' ' ')"
  else
    say "  .env:          keine"
  fi

  if [ -n "$CONFIG" ]; then
    say "  Dienste:"
    service_images | while read -r name image; do
      case $image in
        *solarlog[-_]exporter*)
          what="Solarlog Exporter"
          if [ "$KIND" = python ] || [ "$KIND" = pythons ]; then what="Solarlog Exporter, Python-Version"; fi
          if [ "$KIND" = exporter2 ]; then what="Solarlog Exporter 2"; fi ;;
        *solarlog[-_]hub*) what="Solarlog Hub" ;;
        *open[-_]meteo[-_]exporter*) what="Open-Meteo-Exporter" ;;
        *influxdb:1*) what="InfluxDB 1" ;;
        *influxdb:2*) what="InfluxDB 2" ;;
        *influxdb*) what="InfluxDB" ;;
        *grafana*) what="Grafana" ;;
        *) what="Anderer Dienst" ;;
      esac
      say "    - $name: $what, $(container_state "$name") ($image)"
      case $what in InfluxDB*) say "      Daten: $(influx_storage "$name")" ;; esac
    done
    if [ -z "$(compose ps -aq 2>/dev/null)" ]; then
      say "  Hinweis:       Zu dieser Datei gibt es auf diesem Rechner keine Container (Projekt $PROJECT)."
    fi
    volumes=$(docker volume ls -q --filter "label=com.docker.compose.project=$PROJECT" | tr '\n' ' ')
    say "  Volumes:       ${volumes:-keine}"
  fi

  PLANTS=
  case $KIND in
    exporter2 | hub)
      PLANTS=$(plants)
      if [ -n "$PLANTS" ]; then
        say "  Anlagen:"
        printf '%s\n' "$PLANTS" | sed 's/^/    - /'
      else
        say "  Anlagen:       keine gefunden (nur sichtbar, wenn der Dienst läuft)"
      fi ;;
    python)
      host=$(service_env FTP_HOST)
      name=$(service_env SOLAR_LOG_NAME)
      say "  Anlagen:"
      say "    - ${name:-PV-Anlage}${host:+ (FTP $host)}"
      say "  Datenbank:     $(influx_target "$SERVICE") (Adresse / Organisation / Bucket)" ;;
    pythons)
      usable=$(usable_exporters)
      say "  Anlagen:"
      for name in $EXPORTERS; do
        if printf '%s\n' "$usable" | grep -qxF -- "$name"; then
          say "    - $(plant_name "$name") (FTP $(env_of "$name" FTP_HOST))"
        else
          say "    - $(plant_name "$name") (ohne FTP_HOST oder FTP_DIRECTORY, Dienst $name)"
        fi
      done
      say "  Datenbank (Adresse / Organisation / Bucket):"
      for name in $EXPORTERS; do influx_target "$name"; done | sort -u | sed 's/^/    - /'
      for name in $EXPORTERS; do
        if [ -z "$(influx_service "$name")" ]; then influx_url "$name"; fi
      done | sort -u | while IFS= read -r url; do
        [ -n "$url" ] || continue
        host=${url#*://}; host=${host%:*}
        where="anderer Rechner"
        if is_this_machine "$host"; then where="dieser Rechner"; fi
        version=$(influx_version_at "$url")
        say "      $url: $where, $([ -n "$version" ] && echo "InfluxDB $version" || echo "antwortet nicht")"
      done ;;
  esac

  for name in $(influx_containers); do
    port=$(published_port "$name")
    say "  Außerdem: Container $name, InfluxDB $(container_influx_version "$name")${port:+, erreichbar über Port $port}"
  done
  docker ps -a --format '{{.Label "com.docker.compose.project"}}|{{.Names}}|{{.Image}}|{{.Label "com.docker.compose.project.working_dir"}}' |
    grep -E '^[^|]*\|[^|]*\|[^|]*solarlog[-_](exporter|hub)' |
    while IFS='|' read -r project name image dir; do
      if [ -n "$PROJECT" ] && [ "$project" = "$PROJECT" ]; then continue; fi
      if [ -n "$dir" ]; then
        say "  Außerdem: Container $name ($image) aus dem Ordner $dir."
        say "            Zum Umstellen das Skript dort starten."
      else
        say "  Außerdem: Container $name ($image), ohne Compose gestartet."
        say "            Zum Umstellen siehe $GUIDE"
      fi
    done
}

# --- Actions ---------------------------------------------------------------------

# Loads the image before anything is stopped or changed.
fetch_image () {
  say "Lade $1 ..."
  docker pull -q "$1" >/dev/null && return 0
  if docker image inspect "$1" >/dev/null 2>&1; then
    say "Download nicht möglich, nehme das vorhandene Image."
  else
    error "Das Image lässt sich nicht laden. Nichts geändert."
    return 1
  fi
}

# Docker gives every network its own address range and runs out of them after about 30.
# Succeeds when a new one can be created.
network_available () {
  docker network create "solarlog-hub-test-$$" >/dev/null 2>&1 || return 1
  docker network rm "solarlog-hub-test-$$" >/dev/null 2>&1
}

# Prints a range that neither Docker nor this machine uses.
free_subnet () {
  n=0
  while [ $n -lt 256 ]; do
    if ! { ip route || netstat -rn; } 2>/dev/null | grep -q "10\.231\.$n\." &&
      docker network create --subnet "10.231.$n.0/24" "solarlog-hub-test-$$" >/dev/null 2>&1; then
      docker network rm "solarlog-hub-test-$$" >/dev/null 2>&1
      echo "10.231.$n.0/24"
      return
    fi
    n=$((n + 1))
  done
}

# Sets subnet when the default network of this compose file has to be created and Docker
# has no range left for it. Fails when that cannot be solved here.
check_network () {
  subnet=
  if docker network inspect "${PROJECT}_default" >/dev/null 2>&1 || network_available; then return 0; fi
  # A range chosen in the compose file does not need a free one.
  if printf '%s\n' "$CONFIG" | grep -q '^ *- subnet: '; then return 0; fi
  subnet=$(free_subnet)
  if [ -n "$subnet" ]; then
    say "Docker hat keine freien Adressbereiche für Netzwerke mehr. Das neue Netzwerk bekommt fest $subnet."
    return 0
  fi
  error "Docker kann kein Netzwerk mehr anlegen. \"docker network prune\" entfernt alle unbenutzten Netzwerke. Nichts geändert."
  return 1
}

write_network () { # indentation is that of a top-level networks entry
  printf '  default:\n    ipam:\n      config:\n        - subnet: %s\n' "$subnet"
}

wait_healthy () {
  printf 'Warte auf den Start '
  i=0
  while [ $i -lt "$HUB_WAIT" ]; do
    if compose exec -T "$SERVICE" node -e '
      fetch("http://127.0.0.1:" + (process.env.HTTP_PORT || 8080) + "/health")
        .then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))' >/dev/null 2>&1; then
      say; return 0
    fi
    printf .
    i=$((i + 2)); sleep 2
  done
  say
  compose logs --tail 20 "$SERVICE"
  return 1
}

show_address () {
  inner=$(service_env HTTP_PORT)
  port=$(compose port "$SERVICE" "${inner:-8080}" 2>/dev/null | head -n 1)
  port=${port##*:}
  if [ -z "$port" ]; then port=$inner; fi # network_mode: host
  if [ -n "$port" ] && [ "$port" != 0 ]; then
    ip=$(hostname -I 2>/dev/null | awk '{ print $1 }')
    say "Weboberfläche: http://${ip:-<Adresse dieses Rechners>}:$port"
  fi
}

# Prints why the exporter cannot be switched automatically, or nothing.
switch_obstacle () {
  block=$(service_block "$SERVICE")
  if [ "$(grep -cE '^[[:space:]]+image:.*solarlog[-_]exporter' "$COMPOSE_NAME")" != 1 ]; then
    echo "In $COMPOSE_NAME steht das Image des Exporters nicht genau einmal als \"image:\"-Zeile."
  elif printf '%s\n' "$block" | grep -q '^    build:'; then
    echo "Der Exporter wird aus eigenem Quellcode gebaut (build:)."
  elif printf '%s\n' "$block" | grep -E '^    (command|entrypoint):' | grep -qv ': null$'; then
    echo "Der Dienst $SERVICE hat einen eigenen Startbefehl (command oder entrypoint)."
  elif [ "$KIND" = python ]; then
    influx=$(service_env INFLUXDB_HOST | sed 's#^[a-z]*://##; s#[:/].*##')
    if [ -n "$influx" ] && service_images | grep -qE "^$influx .*influxdb:1"; then
      echo "Der Exporter schreibt in eine InfluxDB 1. Der Hub braucht InfluxDB 2 und kann die alten Daten nicht umwandeln. Du kannst ihn in einem neuen Ordner neu installieren, hier bleibt alles wie es ist."
    elif has_data_mount; then
      echo "Unter /data ist schon ein Ordner eingebunden. Dort speichert der Hub seine Einstellungen."
    else
      for f in compose.override.yaml compose.override.yml docker-compose.override.yml docker-compose.override.yaml; do
        if [ -f "$f" ]; then echo "Es gibt schon eine Ergänzung $f."; return; fi
      done
    fi
  fi
}

write_override () { # PORT
  cat > "$OVERRIDE" <<END
$MARKER
# Ergänzt den bisherigen Dienst um das, was der Hub zusätzlich braucht.
services:
  $SERVICE:
    ports:
      - "$1:8080"
    environment:
      ADMIN_PASSWORD: \${ADMIN_PASSWORD:?ADMIN_PASSWORD in .env setzen}
      DATA_DIR: /data
      HTTP_PORT: "8080"
    volumes:
      - hub-data:/data

volumes:
  hub-data:
END
}

switch_to_hub () {
  title "Umstieg auf Solarlog Hub"
  reason=$(switch_obstacle)
  if [ -n "$reason" ]; then
    say "Das geht hier nicht automatisch: $reason"
    say "Anleitung für Hand: $GUIDE"
    return
  fi
  say "Das passiert:"
  say "  1. $COMPOSE_NAME und .env werden nach $BACKUPS/ kopiert."
  say "  2. In $COMPOSE_NAME wird beim Dienst $SERVICE nur das Image ausgetauscht."
  if [ "$KIND" = python ]; then
    say "  3. $OVERRIDE ergänzt Port, Passwort und Speicherort der Weboberfläche."
    say "  4. Der Dienst startet neu und übernimmt Anlage und Datenbank aus den bisherigen Variablen."
  else
    say "  3. Der Dienst startet neu und übernimmt Anlagen, Passwörter und Datenbank."
  fi
  say "Andere Dienste, Volumes und gespeicherte Daten bleiben unverändert."
  confirm "Jetzt umsteigen?" || return

  port=
  if [ "$KIND" = python ]; then
    ask_port; port=$ANSWER
    if [ -z "$(dotenv_get ADMIN_PASSWORD)" ]; then ask_password; password=$ANSWER; else password=; fi
  fi
  fetch_image "$HUB_IMAGE" || return
  backup_files umstieg || { error "Sicherung fehlgeschlagen. Nichts geändert."; return; }

  before=$PLANTS
  if [ "$KIND" = python ]; then
    write_override "$port"
    if [ -n "$password" ]; then dotenv_set ADMIN_PASSWORD "$password"; fi
  fi
  sed "s#^\([[:space:]]*image:\).*solarlog[-_]exporter.*#\1 $HUB_IMAGE#" "$BACKUP/$COMPOSE_NAME" > "$COMPOSE_NAME"

  service=$SERVICE
  CONFIG=$(compose config 2>/dev/null)
  if ! service_images | grep -qxF "$service $HUB_IMAGE"; then
    restore_files "$BACKUP"
    error "Die geänderte Compose-Datei ist nicht gültig. Der alte Stand ist wiederhergestellt."
    return
  fi

  if ! compose up -d "$SERVICE" || ! wait_healthy; then
    error "Der Hub ist nicht gestartet."
    KIND=hub
    ask "Zurück zum Exporter? (j/n)" j
    case $ANSWER in [jJyY]*) restore_exporter "$BACKUP" ;; esac
    return
  fi
  ok "Solarlog Hub läuft."
  if [ -n "$before" ] && [ "$(plants)" != "$before" ]; then
    error "Die Anlagen stimmen nicht mit denen von vorher überein. Bitte in der Oberfläche prüfen."
  fi
  if [ "$KIND" = python ]; then
    for key in INFLUXDB_ORG INFLUXDB_BUCKET INFLUXDB_TOKEN; do
      if [ -z "$(service_env $key)" ]; then
        say "$key fehlt. Trage die Datenbank in der Oberfläche unter \"Datenbanken\" ein."
        break
      fi
    done
  fi
  show_address
}

# Prints why several exporters cannot be moved into one hub, or nothing.
merge_obstacle () {
  usable=$(usable_exporters)
  if [ -z "$usable" ]; then
    echo "Bei keinem Exporter sind FTP_HOST und FTP_DIRECTORY gesetzt."; return
  fi
  if [ "$(for name in $usable; do influx_target "$name"; done | sort -u | grep -c .)" != 1 ]; then
    echo "Die Exporter schreiben in verschiedene Datenbanken. Der Hub schreibt alle Anlagen in dieselbe."; return
  fi
  twice=$(for name in $usable; do plant_name "$name"; done | tr '[:upper:]' '[:lower:]' | sort | uniq -d | tr '\n' ' ')
  if [ -n "$twice" ]; then
    echo "Mehrere Exporter haben denselben Namen in SOLAR_LOG_NAME: $twice"; return
  fi
  for f in compose.override.yaml compose.override.yml docker-compose.override.yml docker-compose.override.yaml; do
    if [ -f "$f" ]; then echo "Es gibt schon eine Ergänzung $f."; return; fi
  done
}

# Refuses an InfluxDB that is not version 2, whatever its tag says. `latest` may change.
check_influx_version () { # SERVICE
  id=$(container_id "$1")
  if [ -n "$id" ]; then
    image=$(docker inspect -f '{{.Image}}' "$id")
  else
    image=$(service_images | sed -n "s/^$1 //p")
    docker image inspect "$image" >/dev/null 2>&1 || { say "Lade $image ..."; docker pull -q "$image" >/dev/null; }
  fi
  version=$(docker image inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$image" 2>/dev/null |
    sed -n 's/^INFLUXDB_VERSION=//p')
  case $version in
    2.*) return 0 ;;
    1.*) error "$1 ist eine InfluxDB $version. Der Hub braucht InfluxDB 2. Nichts geändert." ;;
    *) error "$1 ($image) ist keine erkennbare InfluxDB 2. Trage in $COMPOSE_NAME das Image influxdb:2 ein, falls deine Daten von Version 2 stammen. Nichts geändert." ;;
  esac
  return 1
}

# An InfluxDB that is not running, has no data here and does not set itself up cannot work.
influx_obstacle () { # SERVICE
  [ "$(container_state "$1")" != "läuft" ] || return 0
  storage=$(influx_storage "$1")
  case $storage in *", vorhanden") return 0 ;; esac
  if [ -z "$(env_of "$1" DOCKER_INFLUXDB_INIT_MODE)" ]; then
    echo "Die Daten von $1 fehlen auf diesem Rechner: $storage. Laufen InfluxDB und Exporter bisher auf einem anderen Rechner, kopiere den Datenordner bei gestoppter InfluxDB hierher und passe den Pfad in $COMPOSE_NAME an."
  fi
}

# The exporters stay in the compose file, but a profile keeps Compose from starting them.
write_merge_override () { # PORT INFLUX_SERVICE
  first=$(printf '%s\n' "$usable" | head -n 1)
  block=$(service_block "$first")
  mode=$(printf '%s\n' "$block" | sed -n 's/^    network_mode: //p')
  inner=8080
  if [ "$mode" = host ]; then inner=$1; fi
  {
    cat <<END
$MARKER
# Ein Hub ersetzt alle Exporter. Diese Datei löschen heißt: wieder der alte Stand.
services:
  solarlog-hub:
    image: $HUB_IMAGE
    restart: unless-stopped
    environment:
      ADMIN_PASSWORD: \${ADMIN_PASSWORD:?ADMIN_PASSWORD in .env setzen}
      TIMEZONE: "$(zone=$(env_of "$first" TIMEZONE); echo "${zone:-Europe/Berlin}")"
      DATA_DIR: /data
      HTTP_PORT: "$inner"
    volumes:
      - hub-data:/data
END
    if [ "$mode" != host ]; then printf '    ports:\n      - "%s:8080"\n' "$1"; fi
    if [ -n "$mode" ]; then
      printf '    network_mode: %s\n' "$mode"
    else
      echo "    networks:"
      for name in $usable $2; do
        service_block "$name" | awk '/^    [^ ]/ { on = ($0 == "    networks:") } on && /^      [^ ].*:/ { sub(/:.*/, ""); print $1 }'
      done | sort -u | sed 's/^/      - /'
      if [ -n "$join_network" ]; then echo "      - influx-extern"; fi
    fi
    hosts=$(printf '%s\n' "$block" | awk '/^    [^ ]/ { on = ($0 == "    extra_hosts:") } on')
    case "$new_url $hosts" in
      *host.docker.internal*host.docker.internal*) ;;
      http://host.docker.internal*) hosts="${hosts:-    extra_hosts:}
      - host.docker.internal=host-gateway" ;;
    esac
    if [ -n "$hosts" ]; then printf '%s\n' "$hosts"; fi
    if [ -n "$2" ]; then
      condition=service_started
      if printf '%s\n' "$block" | grep -q 'condition: service_healthy'; then condition=service_healthy; fi
      printf '    depends_on:\n      %s:\n        condition: %s\n' "$2" "$condition"
    fi
    echo
    echo "  # Bisherige Exporter, abgeschaltet"
    for name in $EXPORTERS; do printf '  %s:\n    profiles: ["exporter-alt"]\n' "$name"; done
    printf '\nvolumes:\n  hub-data:\n'
    if [ -n "$join_network$subnet" ]; then printf '\nnetworks:\n'; fi
    if [ -n "$join_network" ]; then printf '  influx-extern:\n    external: true\n    name: %s\n' "$join_network"; fi
    if [ -n "$subnet" ]; then write_network; fi
  } > "$OVERRIDE"
}

# Writes the hub's first config.json from the exporters' variables. They hold passwords and
# therefore go through stdin. The format is the exporter's version 1, which every hub upgrades.
# A config that a hub has already used is kept.
# shellcheck disable=SC2016,SC2086 # JavaScript, and service names are words
seed_config () { # JSON of docker compose config, address of InfluxDB if it changes
  printf '%s' "$1" | docker compose run --rm --no-deps -T solarlog-hub node -e '
    const fs = require("fs"), { randomUUID } = require("crypto");
    const path = "/data/config.json";
    if (fs.existsSync(path) && JSON.parse(fs.readFileSync(path, "utf8")).version !== 1) process.exit(0);
    const { services } = JSON.parse(fs.readFileSync(0, "utf8"));
    // Compose writes $ as $$ so that its output can be read again.
    const [address, ...names] = process.argv.slice(1);
    const envs = names.map((name) => (key) =>
      String(services[name].environment?.[key] ?? "").replaceAll("$$", "$"));
    const [first] = envs;
    let url = (address || first("INFLUXDB_HOST")).trim().replace(/\/+$/, "");
    if (url && !/^https?:/i.test(url)) url = "http://" + url;
    if (url && !/:\d+$/.test(url)) url += ":" + (first("INFLUXDB_PORT") || "8086");
    const config = {
      version: 1,
      influx: { url, org: first("INFLUXDB_ORG"), bucket: first("INFLUXDB_BUCKET"), token: first("INFLUXDB_TOKEN") },
      installations: envs.map((env) => ({
        id: randomUUID(),
        name: env("SOLAR_LOG_NAME").trim() || "PV-Anlage",
        source: {
          type: "ftp",
          host: env("FTP_HOST"),
          username: env("FTP_USERNAME"),
          password: env("FTP_PASSWORD"),
          directory: env("FTP_DIRECTORY"),
        },
      })),
    };
    fs.writeFileSync(path, JSON.stringify(config, null, 2), { mode: 0o600 });
  ' "$2" $usable
}

# Names of running InfluxDB containers on this machine that do not belong to this compose file
influx_containers () {
  docker ps --format '{{.Names}}|{{.Image}}|{{.Label "com.docker.compose.project"}}' |
    while IFS='|' read -r name image project; do
      case "$name $image" in *influx*) ;; *) continue ;; esac
      if [ -n "$PROJECT" ] && [ "$project" = "$PROJECT" ]; then continue; fi
      # Tools such as Telegraf or Chronograf may carry the name as well.
      if [ -n "$(container_influx_version "$name")" ]; then echo "$name"; fi
    done
}

container_influx_version () {
  docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$1" | sed -n 's/^INFLUXDB_VERSION=//p' | head -n 1
}

# Port on this machine under which other containers reach a container's 8086, or nothing
published_port () {
  if [ "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$1")" = host ]; then echo 8086; return; fi
  docker port "$1" 8086/tcp 2>/dev/null | grep -v '^127\.' | sed -n 's/.*://p' | head -n 1
}

# Sets new_url, and join_network when only a Docker network leads to the container.
use_influx_container () { # NAME
  version=$(container_influx_version "$1")
  case $version in
    2.*) ;;
    *) error "$1 ist InfluxDB $version. Der Hub braucht InfluxDB 2. Nichts geändert."; return 1 ;;
  esac
  port=$(published_port "$1")
  if [ -n "$port" ]; then
    new_url=http://host.docker.internal:$port
    check_influx_access "http://127.0.0.1:$port"
    return 0
  fi
  join_network=$(docker inspect -f '{{range $n, $_ := .NetworkSettings.Networks}}{{println $n}}{{end}}' "$1" |
    grep -vxE 'bridge|host|none|' | head -n 1)
  if [ -z "$join_network" ]; then
    error "$1 hat weder einen veröffentlichten Port noch ein eigenes Docker-Netzwerk. Der Hub kann ihn so nicht erreichen. Nichts geändert."
    return 1
  fi
  new_url=http://$1:8086
  ip=$(docker inspect -f "{{(index .NetworkSettings.Networks \"$join_network\").IPAddress}}" "$1")
  check_influx_access "http://$ip:8086"
}

# Asks for another address and sets new_url. Without a port it tries the old one, then 8086.
ask_influx_address () { # OLD_PORT
  while :; do
    ask "Adresse der InfluxDB, zum Beispiel 192.168.1.10:8086 (leer: abbrechen)"
    address=$(printf '%s' "$ANSWER" | tr -d '[:space:]' | sed 's#/*$##')
    [ -n "$address" ] || { say "Nichts geändert."; return 1; }
    case $address in http://* | https://*) ;; *) address=http://$address ;; esac
    case ${address#*://} in
      localhost | localhost:* | 127.*)
        say "Im Container des Hubs ist damit der Container selbst gemeint. Bitte die Adresse im Netzwerk eingeben."
        continue ;;
      *[!A-Za-z0-9.:-]*) say "Bitte nur Adresse und Port eingeben."; continue ;;
      *:*) candidates=$address ;;
      *) candidates="$address:$1 $address:8086" ;;
    esac
    for new_url in $candidates; do
      version=$(influx_version_at "$new_url")
      case $version in
        2.*) ok "Unter $new_url antwortet InfluxDB $version."; return 0 ;;
        "") say "Unter $new_url antwortet keine InfluxDB." ;;
        *) say "Unter $new_url läuft InfluxDB $version. Der Hub braucht InfluxDB 2." ;;
      esac
    done
  done
}

# Warns when token, organisation or bucket of the exporters are not valid at an address.
# The token goes through stdin, so that it does not show up in the process list.
check_influx_access () { # URL
  command -v curl >/dev/null 2>&1 || return 0
  bucket=$(env_of "$first" INFLUXDB_BUCKET)
  org=$(env_of "$first" INFLUXDB_ORG)
  answer=$({
    printf 'header = "Authorization: Token %s"\n' "$(env_of "$first" INFLUXDB_TOKEN | sed 's/[\\"]/\\&/g')"
    printf 'data-urlencode = "org=%s"\n' "$(printf '%s' "$org" | sed 's/[\\"]/\\&/g')"
    printf 'data-urlencode = "name=%s"\n' "$(printf '%s' "$bucket" | sed 's/[\\"]/\\&/g')"
  } | curl -s -m 5 --noproxy "*" -G -K - "$1/api/v2/buckets")
  case $answer in
    *'"retentionRules"'*) ok "Token, Organisation $org und Bucket $bucket gelten dort." ;;
    *'"unauthorized"'*)
      say "Achtung: Das Token der Exporter gilt dort nicht. Vermutlich ist das eine andere InfluxDB als bisher,"
      say "und deine Solarlog-Daten liegen nicht darin."
      foreign_influx_hint ;;
    *)
      say "Achtung: Organisation $org oder Bucket $bucket gibt es dort nicht, oder das Token darf sie nicht lesen."
      say "Vermutlich liegen deine Solarlog-Daten nicht in dieser InfluxDB."
      foreign_influx_hint ;;
  esac
}

foreign_influx_hint () {
  say "Steigst du trotzdem um, schlagen Importe fehl, bis in der Oberfläche unter \"Datenbanken\" ein Bucket und"
  say "ein Token dieser InfluxDB stehen. Der Hub liest dann neu ein, was noch auf dem FTP-Server liegt."
  say "Ältere Daten übernimmt er nicht."
}

# Decides which InfluxDB the hub uses. Sets influx to its service in this file, or empty when
# it runs elsewhere, and new_url when the address differs from the exporters' one.
choose_influx () {
  influx=$(influx_service "$first")
  url=$(influx_url "$first")
  if [ -n "$influx" ] || [ -z "$url" ]; then return 0; fi
  host=${url#*://}; port=${host##*:}; host=${host%:*}
  if is_this_machine "$host"; then
    influx=$(influx_service_on_port "$port")
    if [ -n "$influx" ]; then return 0; fi
  fi
  version=$(influx_version_at "$url")
  own=$(influx_services | head -n 1)
  say "Die Exporter schreiben nach $url ($([ -n "$version" ] && echo "InfluxDB $version" || echo "antwortet nicht"))."
  say "  1) Diese Adresse weiter benutzen"
  say "  2) Andere Adresse eingeben"
  choices="same address"; number=2
  # No default for an address that does not answer.
  default=; if [ -n "$version" ]; then default=1; fi
  if [ -n "$own" ]; then
    number=3; choices="$choices service"
    say "  3) Dienst $own aus dieser Compose-Datei benutzen, Daten: $(influx_storage "$own")"
  fi
  for name in $(influx_containers); do
    number=$((number + 1)); choices="$choices container:$name"
    say "  $number) Laufenden Container $name auf diesem Rechner benutzen (InfluxDB $(container_influx_version "$name"))"
  done
  say "  0) Abbrechen"
  ask "Welche InfluxDB soll der Hub benutzen?" "$default"
  case $ANSWER in *[!0-9]* | ???* | "") choice= ;; 0) choice= ;; *)
    # shellcheck disable=SC2086 # the choices are a list of words
    choice=$(printf '%s\n' $choices | sed -n "${ANSWER}p") ;;
  esac
  case $choice in
    same)
      case $version in
        2.*) ;;
        "") error "Unter $url antwortet keine InfluxDB. Starte sie zuerst oder gib eine andere Adresse ein. Nichts geändert."; return 1 ;;
        *) error "Unter $url läuft InfluxDB $version. Der Hub braucht InfluxDB 2. Nichts geändert."; return 1 ;;
      esac
      check_influx_access "$url"
      return 0 ;;
    address)
      ask_influx_address "$port" || return 1
      check_influx_access "$new_url" ;;
    service) influx=$own; new_url=http://$own:8086 ;;
    container:*) use_influx_container "${choice#container:}" || return 1 ;;
    *) say "Nichts geändert."; return 1 ;;
  esac
  if [ "$new_url" = "$url" ]; then return 0; fi
  others=$(for name in $(service_images | cut -d' ' -f1); do
    if ! printf '%s\n' "$EXPORTERS" | grep -qxF -- "$name" && [ "$(influx_url "$name")" = "$url" ]; then echo "$name"; fi
  done | tr '\n' ' ')
  if [ -n "$others" ]; then
    say "Achtung: Diese Dienste schreiben weiter nach $url, bis du INFLUXDB_HOST und INFLUXDB_PORT bei ihnen änderst: $others"
  fi
}

adjust_folders () {
  title "Pfade der kopierten Ordner anpassen"
  moved=$(moved_folders)
  say "Diese Ordner aus $COMPOSE_NAME gibt es hier nicht, gleichnamige liegen aber in diesem Ordner:"
  printf '%s\n' "$moved" | while IFS= read -r device; do say "  $device -> $PWD/${device##*/}"; done
  say "Eine InfluxDB muss beim Kopieren gestoppt gewesen sein, sonst können Daten fehlen."
  confirm "Pfade in $COMPOSE_NAME ändern?" || return
  backup_files pfade || { error "Sicherung fehlgeschlagen. Nichts geändert."; return; }
  edits=$(mktemp) || return
  printf '%s\n' "$moved" | while IFS= read -r device; do
    old=$(printf '%s' "$device" | sed 's/[][\.*^$#]/\\&/g')
    new=$(printf '%s' "$PWD/${device##*/}" | sed 's/[\&#]/\\&/g')
    printf '%s\n' "s#^\\([[:space:]]*device:[[:space:]]*[\"']\\{0,1\\}\\)$old\\(/\\{0,1\\}[\"']\\{0,1\\}[[:space:]]*\\)\$#\\1$new\\2#"
  done > "$edits"
  sed -f "$edits" "$BACKUP/$COMPOSE_NAME" > "$COMPOSE_NAME"
  rm -f "$edits"
  CONFIG=$(compose config 2>/dev/null)
  if [ -z "$CONFIG" ] || [ -n "$(moved_folders)" ]; then
    cat "$BACKUP/$COMPOSE_NAME" > "$COMPOSE_NAME"
    error "Die Pfade ließen sich nicht ändern. Der alte Stand ist wiederhergestellt."
  else
    ok "Pfade angepasst."
  fi
}

merge_into_hub () {
  title "Alle Exporter durch einen Solarlog Hub ersetzen"
  reason=$(merge_obstacle)
  if [ -n "$reason" ]; then
    say "Das geht hier nicht automatisch: $reason"
    say "Anleitung für Hand: $GUIDE"
    return
  fi
  usable=$(usable_exporters)
  first=$(printf '%s\n' "$usable" | head -n 1)
  new_url=; join_network=
  choose_influx || return
  if [ -n "$influx" ]; then
    reason=$(influx_obstacle "$influx")
    if [ -n "$reason" ]; then say "Das geht noch nicht: $reason"; say "Nichts geändert."; return; fi
  fi
  count=$(printf '%s\n' "$usable" | grep -c .)
  say "Das passiert:"
  say "  1. $OVERRIDE wird angelegt. $COMPOSE_NAME bleibt unverändert."
  say "  2. Die Exporter werden beendet und nicht mehr gestartet."
  say "  3. Ein Hub startet und übernimmt $count Anlagen mit FTP-Zugang und die Datenbank."
  if [ "$count" != "$(printf '%s\n' "$EXPORTERS" | grep -c .)" ]; then
    say "     Exporter ohne FTP_HOST oder FTP_DIRECTORY werden nicht übernommen."
  fi
  if [ -n "$influx" ] && [ "$(container_state "$influx")" != "läuft" ]; then
    say "  Achtung: $influx läuft nicht und wird mitgestartet. Daten: $(influx_storage "$influx")."
    say "  Fehlen die Daten hier, beginnt die Datenbank leer."
  fi
  for key in INFLUXDB_HOST INFLUXDB_ORG INFLUXDB_BUCKET INFLUXDB_TOKEN; do
    if [ -z "$(env_of "$first" $key)" ]; then
      say "  Achtung: $key fehlt. Die Datenbank trägst du danach in der Oberfläche ein."
    fi
  done
  say "Andere Dienste, Volumes und gespeicherte Daten bleiben unverändert."
  confirm "Jetzt umsteigen?" || return

  ask_port; port=$ANSWER
  if [ -z "$(dotenv_get ADMIN_PASSWORD)" ]; then ask_password; password=$ANSWER; else password=; fi
  if [ -n "$influx" ]; then check_influx_version "$influx" || return; fi
  fetch_image "$HUB_IMAGE" || return
  check_network || return
  json=$(compose config --format json 2>/dev/null) || { error "Docker Compose ist zu alt. Nichts geändert."; return; }
  backup_files umstieg || { error "Sicherung fehlgeschlagen. Nichts geändert."; return; }
  # The way back starts exactly the exporters that ran before.
  for name in $EXPORTERS; do
    if [ "$(container_state "$name")" != "nicht angelegt" ] && [ "$(container_state "$name")" != "gestoppt" ]; then echo "$name"; fi
  done > "$BACKUP/exporter-liefen"

  write_merge_override "$port" "$influx"
  if [ -n "$password" ]; then dotenv_set ADMIN_PASSWORD "$password"; fi
  old_config=$CONFIG
  if ! CONFIG=$(compose config) || ! service_images | grep -qxF "solarlog-hub $HUB_IMAGE" || ! seed_config "$json" "$new_url"; then
    CONFIG=$old_config
    restore_files "$BACKUP"
    error "Die Einstellungen ließen sich nicht übernehmen. Der alte Stand ist wiederhergestellt."
    return
  fi
  # What the host reaches may be closed to containers, for example by a firewall.
  if [ -z "$influx" ] && [ -n "${new_url:-$url}" ] && ! compose run --rm --no-deps -T solarlog-hub node -e '
    fetch(process.argv[1] + "/health", { signal: AbortSignal.timeout(10000) }).then(() => process.exit(0), () => process.exit(1))
  ' "${new_url:-$url}"; then
    CONFIG=$old_config
    restore_files "$BACKUP"
    error "Ein Container erreicht ${new_url:-$url} nicht, vielleicht wegen einer Firewall. Der alte Stand ist wiederhergestellt."
    return
  fi

  exporters=$EXPORTERS
  SERVICE=solarlog-hub; KIND=hub
  # Removed, not only stopped, or `restart: always` brings them back. They hold no data.
  remove_exporters "$exporters"
  if ! compose up -d "$SERVICE" || ! wait_healthy; then
    error "Der Hub ist nicht gestartet."
    ask "Zurück zu den Exportern? (j/n)" j
    case $ANSWER in [jJyY]*) restore_exporter "$BACKUP" ;; esac
    return
  fi
  ok "Solarlog Hub läuft mit $(plants | grep -c .) Anlagen."
  show_address
}

remove_exporters () {
  # shellcheck disable=SC2086 # service names are words
  compose --profile exporter-alt rm -sf $1
}

back_to_exporter () {
  title "Zurück zum Exporter"
  source=$(last_switch_backup)
  say "Stellt die Dateien aus $source wieder her."
  say "Einstellungen, die du seit dem Umstieg im Hub geändert hast, gelten im Exporter nicht."
  say "Die Daten in InfluxDB bleiben."
  confirm "Jetzt zurückstellen?" || return
  restore_exporter "$source"
}

restore_exporter () { # BACKUP
  source=$1
  backup_files rueckweg || { error "Sicherung fehlgeschlagen. Nichts geändert."; return; }
  if [ -f "$source/exporter-liefen" ]; then restore_exporters "$source"; return; fi
  id=$(container_id "$SERVICE")
  if [ -n "$id" ]; then
    compose stop "$SERVICE" || { error "Der Hub lässt sich nicht stoppen. Nichts geändert."; return; }
    # The exporter cannot read the hub's config. --volumes-from also covers unnamed volumes.
    if ! docker run --rm --volumes-from "$id" --entrypoint sh "$(docker inspect -f '{{.Image}}' "$id")" -c '
      cd "${DATA_DIR:-/data}" && [ -f config.v1.json ] || exit 0
      cp -p config.json config.hub.json && cp -p config.v1.json config.json' </dev/null; then
      compose start "$SERVICE"
      error "Die Konfiguration des Exporters ließ sich nicht wiederherstellen. Der Hub läuft weiter."
      return
    fi
  fi
  if restore_files "$source" && compose up -d "$SERVICE"; then
    ok "Der Exporter ist wieder gestartet."
    start_weather "$source"
  else
    error "Der Exporter ist nicht gestartet. Die alten Dateien liegen in $source."
  fi
}

# After merge_into_hub: the hub's volume stays, so its settings are there for another switch.
restore_exporters () { # BACKUP
  if ! compose rm -sf "$SERVICE"; then error "Der Hub lässt sich nicht beenden."; return; fi
  restore_files "$1" || { error "Die alten Dateien liegen in $1."; return; }
  start_weather "$1"
  running=$(cat "$1/exporter-liefen")
  if [ -z "$running" ]; then
    ok "Der alte Stand ist wiederhergestellt. Vorher lief kein Exporter, deshalb wurde keiner gestartet."
    return
  fi
  # shellcheck disable=SC2086 # service names are words
  if compose up -d $running; then ok "Die Exporter sind wieder gestartet."
  else error "Die Exporter sind nicht gestartet. Die alten Dateien liegen in $1."; fi
}

# Weather exporters that move_weather switched off after this switch
start_weather () { # BACKUP
  [ -s "$1/wetter-liefen" ] || return 0
  # shellcheck disable=SC2046 # service names are words
  if compose up -d $(cat "$1/wetter-liefen"); then ok "Die Open-Meteo-Exporter sind wieder gestartet."
  else error "Die Open-Meteo-Exporter sind nicht gestartet."; fi
}

# Per weather exporter: service, latitude, longitude, measurement, system and two more names
# its plant could have, separated by tabs. No secrets.
weather_settings () (
  # Exporters replaced by the hub are hidden behind a profile.
  CONFIG=$(compose --profile exporter-alt config 2>/dev/null)
  for name in $1; do
    suffix=$(printf '%s' "$name" | sed 's/.*exporter[-_]*//')
    neighbour=$(service_images | grep 'solarlog[-_]exporter' | cut -d' ' -f1 | while read -r other; do
      if [ -n "$suffix" ] && [ "$(printf '%s' "$other" | sed 's/.*exporter[-_]*//')" = "$suffix" ]; then plant_name "$other"; fi
    done | head -n 1)
    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$name" "$(env_of "$name" OPEN_METEO_LATITUDE)" \
      "$(env_of "$name" OPEN_METEO_LONGITUDE)" "$(env_of "$name" OPEN_METEO_INFLUXDB_MEASUREMENT)" \
      "$(env_of "$name" SYSTEM_NAME)" "$(env_of "$name" SOLAR_LOG_NAME)" "$neighbour"
  done
)

# Gives the settings on stdin to the running hub through its API. Prints "ok" or "no", the
# service and a text per line, separated by tabs.
# shellcheck disable=SC2016 # JavaScript
configure_weather () {
  docker compose exec -T "$SERVICE" node -e '
    const base = "http://127.0.0.1:" + (process.env.HTTP_PORT || 8080);
    const fail = (text) => { console.error(text); process.exit(1); };
    let cookie = "";
    const api = async (method, path, body) => {
      const response = await fetch(base + path, {
        method,
        headers: { origin: base, cookie, "content-type": "application/json" },
        body: body && JSON.stringify(body),
      });
      cookie ||= response.headers.get("set-cookie")?.split(";")[0] ?? "";
      const answer = await response.json().catch(() => null);
      if (response.ok) return answer;
      throw new Error(Object.values(answer?.fields ?? {}).join(", ") || answer?.error || "HTTP " + response.status);
    };
    (async () => {
      const lines = require("fs").readFileSync(0, "utf8").split("\n").filter(Boolean);
      await api("POST", "/api/login", { password: process.env.ADMIN_PASSWORD ?? "" });
      const plants = await api("GET", "/api/installations");
      const print = (...parts) => console.log(parts.map((p) => p.replace(/\p{Cc}/gu, "")).join("\t"));
      for (const line of lines) {
        const [service, latitude, longitude, measurement, system, ...names] = line.split("\t");
        const same = (name) => name && plants.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
        const plant = [system, ...names].map(same).find(Boolean);
        const where = "Koordinaten " + latitude + ", " + longitude;
        if (!plant) { print("no", service, "keine passende Anlage im Hub, " + where); continue; }
        try {
          const known = plant.plant?.latitude !== undefined;
          const saved = await api("PUT", "/api/installations/" + plant.id, {
            plant: { ...plant.plant, ...(known ? {} : { latitude, longitude }) },
            weather: { measurement, system: system === plant.name ? "" : system },
          });
          if (saved.plant?.latitude === undefined) print("no", service, "keine Koordinaten eingetragen");
          else if (measurement && !saved.weather) print("no", service, "dieser Hub kann noch kein Wetter speichern");
          else print("ok", service, plant.name + (known ? " (Standort war schon eingetragen)" : ""));
        } catch (err) { print("no", service, plant.name + ": " + err.message + ", " + where); }
      }
    })().catch((err) => fail(err.message));'
}

# Hides services behind the profile of the replaced exporters. Fails when that needs a person.
switch_off () { # SERVICES
  for f in compose.override.yaml compose.override.yml docker-compose.override.yml docker-compose.override.yaml; do
    if [ -f "$f" ] && { [ "$f" != "$OVERRIDE" ] || ! own_override; }; then
      say "Die Ergänzung $f ist nicht von diesem Skript. Entferne diese Dienste selbst aus $COMPOSE_NAME:"
      printf '%s\n' "$1" | sed 's/^/  - /'
      return 1
    fi
  done
  backup_files wetter || { error "Sicherung fehlgeschlagen. Die Open-Meteo-Exporter laufen weiter."; return 1; }
  if [ ! -f "$OVERRIDE" ]; then printf '%s\nservices:\n' "$MARKER" > "$OVERRIDE"; fi
  new=$(mktemp) || return 1
  awk -v names="$(printf '%s' "$1" | tr '\n' ' ')" '
    { print }
    /^services:/ {
      print "  # Open-Meteo-Exporter, abgeschaltet: Das Wetter holt der Hub."
      n = split(names, name, " ")
      for (i = 1; i <= n; i++) printf "  %s:\n    profiles: [\"exporter-alt\"]\n", name[i]
      print ""
    }' "$OVERRIDE" > "$new" && cat "$new" > "$OVERRIDE"
  rm -f "$new"
  if ! compose config -q || compose config --services | grep -qxF "$1"; then
    if [ -f "$BACKUP/$OVERRIDE" ]; then cat "$BACKUP/$OVERRIDE" > "$OVERRIDE"; else rm -f "$OVERRIDE"; fi
    error "Die Open-Meteo-Exporter ließen sich nicht abschalten und laufen weiter. Entferne sie selbst aus $COMPOSE_NAME."
    return 1
  fi
}

move_weather () {
  title "Open-Meteo-Exporter in den Hub übernehmen"
  names=$(weather_exporters)
  settings=$(weather_settings "$names")
  say "Das passiert:"
  say "  1. Der Hub wird aktualisiert."
  say "  2. Er bekommt Standort, Messung und Namen von: $(printf '%s' "$names" | tr '\n' ' ')"
  say "  3. Er schreibt das Wetter stündlich in seine Datenbanken, im selben Format wie bisher."
  say "  4. Übernommene Open-Meteo-Exporter werden in $OVERRIDE abgeschaltet."
  say "$COMPOSE_NAME und gespeicherte Daten bleiben unverändert."
  confirm "Jetzt übernehmen?" || return

  fetch_image "$IMAGE" || return
  if ! compose up -d "$SERVICE" || ! wait_healthy; then error "Der Hub ist nicht gestartet."; return; fi
  if ! result=$(printf '%s\n' "$settings" | configure_weather); then
    error "Die Einstellungen ließen sich nicht übernehmen. Die Open-Meteo-Exporter laufen weiter."
    return
  fi
  tab=$(printf '\t')
  printf '%s\n' "$result" | while IFS=$tab read -r state name text; do
    if [ "$state" = ok ]; then ok "$name: $text"; else say "Nicht übernommen: $name, $text"; fi
  done
  moved=$(printf '%s\n' "$result" | sed -n "s/^ok$tab\([^$tab]*\)$tab.*/\1/p")
  if [ -z "$moved" ]; then return; fi

  running=$(for name in $moved; do
    case $(container_state "$name") in "nicht angelegt" | gestoppt) ;; *) echo "$name" ;; esac
  done)
  switch_off "$moved" || return
  source=$(last_switch_backup)
  if [ -n "$source" ] && [ -n "$running" ]; then printf '%s\n' "$running" >> "$source/wetter-liefen"; fi
  remove_exporters "$moved"
  ok "Das Wetter holt jetzt der Hub."
  say "Für eine Ertragsprognose trage in der Oberfläche bei jeder Anlage Leistung, Neigung und Ausrichtung ein."
}

update_hub () {
  title "Solarlog Hub aktualisieren"
  old=$(docker inspect -f '{{.Image}}' "$(container_id "$SERVICE")" 2>/dev/null)
  fetch_image "$IMAGE" || return
  if [ "$(docker image inspect -f '{{.Id}}' "$IMAGE")" = "$old" ]; then
    ok "Schon auf dem neuesten Stand."
    if [ "$(container_state "$SERVICE")" = "läuft" ]; then return; fi
  fi
  if compose up -d "$SERVICE" && wait_healthy; then
    ok "Solarlog Hub läuft."
    show_address
  else
    error "Der Hub ist nicht gestartet."
  fi
}

show_logs () {
  title "Letzte Meldungen"
  compose logs --tail 30 "$SERVICE"
}

install_new () { # with-influxdb | existing-influxdb
  title "Solarlog Hub neu installieren"
  if [ "$1" = with-influxdb ]; then
    file=docker-compose.yml
    say "Legt docker-compose.yml und .env in $PWD an und startet den Hub mit InfluxDB 2."
  else
    file=examples/docker-compose.existing-influxdb.yml
    say "Legt docker-compose.yml und .env in $PWD an und startet nur den Hub."
  fi
  confirm "Jetzt installieren?" || return
  ask_port; port=$ANSWER
  if [ -z "$(dotenv_get ADMIN_PASSWORD)" ]; then ask_password; password=$ANSWER; else password=; fi

  fetch_image "$HUB_IMAGE" || return
  PROJECT=$(printf '%s' "${PWD##*/}" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9_-')
  check_network || return
  new=$(mktemp) || return
  if ! download "$file" "$new"; then
    rm -f "$new"; error "Die Compose-Datei lässt sich nicht laden. Nichts geändert."; return
  fi
  COMPOSE_NAME=docker-compose.yml
  if [ -f .env ]; then
    backup_files installation || { rm -f "$new"; error "Sicherung fehlgeschlagen. Nichts geändert."; return; }
  fi
  if [ -n "$password" ]; then dotenv_set ADMIN_PASSWORD "$password"; fi
  dotenv_set HTTP_PORT "$port"
  if [ "$1" = with-influxdb ]; then
    for key in INFLUXDB_PASSWORD INFLUXDB_TOKEN; do
      if [ -z "$(dotenv_get $key)" ]; then dotenv_set $key "$(random_hex 32)"; fi
    done
  fi
  sed "s#^\([[:space:]]*image:\).*solarlog-hub.*#\1 $HUB_IMAGE#" "$new" > docker-compose.yml
  if [ -n "$subnet" ]; then { printf '\nnetworks:\n'; write_network; } >> docker-compose.yml; fi
  chmod 644 docker-compose.yml
  rm -f "$new"

  SERVICE=solarlog-hub
  if compose up -d && wait_healthy; then
    ok "Solarlog Hub läuft."
    CONFIG=$(compose config 2>/dev/null)
    show_address
    if [ "$1" = existing-influxdb ]; then
      say "Trage dort unter \"Datenbanken\" deine InfluxDB 2 ein und füge deine Anlagen hinzu."
    else
      say "Melde dich als \"admin\" an und füge deine Anlagen hinzu. Die InfluxDB ist schon eingetragen."
    fi
  else
    error "Der Hub ist nicht gestartet. Ist der Port $port frei? Du kannst ihn in der .env als HTTP_PORT ändern."
  fi
}

# --- Menu ------------------------------------------------------------------------

add () { # ACTION TEXT
  COUNT=$((COUNT + 1))
  ACTIONS="$ACTIONS $1"
  say "  $COUNT) $2"
}

menu () {
  title "Was möchtest du machen?"
  COUNT=0; ACTIONS=
  case $KIND in
    empty)
      add new "Solarlog Hub neu installieren, mit eigener InfluxDB 2"
      add new_existing "Solarlog Hub neu installieren, InfluxDB 2 läuft schon woanders" ;;
    exporter2 | python)
      add switch "Auf Solarlog Hub umsteigen"
      add logs "Letzte Meldungen des Exporters zeigen" ;;
    pythons)
      add merge "Alle Exporter durch einen Solarlog Hub ersetzen" ;;
    hub)
      add update "Solarlog Hub aktualisieren"
      if [ -n "$(last_switch_backup)" ]; then add back "Zurück zum Exporter"; fi
      add logs "Letzte Meldungen des Hubs zeigen"
      if [ -n "$(weather_exporters)" ]; then add weather "Open-Meteo-Exporter in den Hub übernehmen"; fi ;;
    several)
      say "  Hier stehen Hub, Exporter 2 und Python-Version nebeneinander. Das stellt das Skript nicht automatisch um."
      say "  Anleitung: $GUIDE" ;;
    other)
      say "  In dieser Compose-Datei ist kein Solarlog Exporter. Starte das Skript in dessen Ordner,"
      say "  oder für eine neue Installation in einem leeren Ordner." ;;
  esac
  if [ -n "$(moved_folders)" ]; then add folders "Pfade der hierher kopierten Ordner anpassen"; fi
  say "  0) Beenden"
  ask "Auswahl" 0
  case $ANSWER in
    0) exit 0 ;;
    *[!0-9]* | ???*) say "Diese Auswahl gibt es nicht."; return ;;
  esac
  # shellcheck disable=SC2086 # the actions are a list of words
  action=$(printf '%s\n' $ACTIONS | sed -n "${ANSWER}p")
  case $action in
    new) install_new with-influxdb ;;
    new_existing) install_new existing-influxdb ;;
    switch) switch_to_hub ;;
    merge) merge_into_hub ;;
    folders) adjust_folders ;;
    back) back_to_exporter ;;
    update) update_hub ;;
    logs) show_logs ;;
    weather) move_weather ;;
    *) say "Diese Auswahl gibt es nicht." ;;
  esac
}

# --- Self-update -----------------------------------------------------------------

# Complete and without syntax errors. Every version starts and ends with these lines.
is_whole_script () {
  [ "$(head -n 1 "$1")" = "#!/bin/sh" ] && [ "$(tail -n 1 "$1")" = main ] && sh -n "$1" 2>/dev/null
}

# Replaces this file by the version in HUB_SOURCE and starts that. Whatever goes wrong,
# the present version carries on.
self_update () {
  # HUB_UPDATE=done: just updated, do not look again.
  case ${HUB_UPDATE:-} in no | done) return ;; esac
  # Read from a pipe, there is no file to replace.
  if [ ! -f "$0" ] || ! is_whole_script "$0"; then return; fi
  # A developer's checkout is not touched.
  if git -C "$(dirname "$0")" ls-files --error-unmatch "$(basename "$0")" >/dev/null 2>&1; then return; fi

  newest=$(mktemp) || return
  if ! download install.sh "$newest" 2>/dev/null || ! is_whole_script "$newest"; then
    say "Die neueste Fassung des Skripts ist nicht abrufbar, die vorhandene läuft weiter."
  elif ! cmp -s "$newest" "$0"; then
    # The shell still reads the old file, so it is replaced as a whole and not overwritten.
    # The copy keeps owner and mode.
    if cp -p "$0" "$0.neu" 2>/dev/null && cat "$newest" > "$0.neu" && mv -f "$0.neu" "$0"; then
      rm -f "$newest"
      ok "Skript auf die neueste Fassung aktualisiert."
      HUB_UPDATE="done"
      export HUB_UPDATE
      exec sh "$0"
    fi
    rm -f "$0.neu"
    say "Es gibt eine neuere Fassung des Skripts, sie lässt sich hier aber nicht speichern. Die vorhandene läuft weiter."
  fi
  rm -f "$newest"
}

main () {
  title "Solarlog Hub: Installation und Umstieg"
  self_update
  command -v docker >/dev/null 2>&1 ||
    die "Docker fehlt. Anleitung: https://docs.docker.com/engine/install/"
  docker info >/dev/null 2>&1 ||
    die "Docker ist nicht erreichbar. Läuft es? Sonst starte das Skript mit: sudo sh install.sh"
  docker compose version >/dev/null 2>&1 ||
    die "Docker Compose 2 fehlt. Anleitung: https://docs.docker.com/compose/install/"
  if [ -n "${COMPOSE_FILE:-}$(dotenv_get COMPOSE_FILE)" ]; then
    die "COMPOSE_FILE ist gesetzt. Damit kommt das Skript nicht zurecht, siehe $GUIDE"
  fi
  while :; do
    detect
    show_detected
    menu
  done
}

# On the last line, so that a partly loaded script does nothing.
main
