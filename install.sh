#!/bin/sh
# Installs Solarlog Hub or switches an existing solarlog-exporter to it.
# Run it in the folder that holds (or shall hold) the compose file:
#   curl -fO https://raw.githubusercontent.com/marc2016/solarlog-hub/main/install.sh
#   sh install.sh
#
# It never deletes volumes or stored data, and copies every file it changes to
# solarlog-hub-sicherung/ first. Specification: openspec/specs/install-script/spec.md
#
# Settings for tests:
#   HUB_IMAGE   image to install
#   HUB_SOURCE  base URL of the compose files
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
  if command -v curl >/dev/null 2>&1; then curl -fsSL -o "$2" "$HUB_SOURCE/$1"
  elif command -v wget >/dev/null 2>&1; then wget -qO "$2" "$HUB_SOURCE/$1"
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

# Value of an environment variable of the detected service
service_env () {
  service_block "$SERVICE" | sed -n "s/^      $1: //p" | head -n 1 | sed "s/^\"\(.*\)\"\$/\1/; s/^'\(.*\)'\$/\1/"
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
# KIND: empty (no compose file), other, several, exporter2, python, hub
detect () {
  COMPOSE_NAME=; CONFIG=; PROJECT=; SERVICE=; IMAGE=; KIND=empty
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
    *) KIND=several; return ;;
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
          if [ "$KIND" = python ]; then what="Solarlog Exporter, Python-Version"; fi
          if [ "$KIND" = exporter2 ]; then what="Solarlog Exporter 2"; fi ;;
        *solarlog[-_]hub*) what="Solarlog Hub" ;;
        *influxdb:1*) what="InfluxDB 1" ;;
        *influxdb:2*) what="InfluxDB 2" ;;
        *influxdb*) what="InfluxDB" ;;
        *grafana*) what="Grafana" ;;
        *) what="Anderer Dienst" ;;
      esac
      say "    - $name: $what, $(container_state "$name") ($image)"
    done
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
      say "    - ${name:-PV-Anlage}${host:+ (FTP $host)}" ;;
  esac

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
  else
    error "Der Exporter ist nicht gestartet. Die alten Dateien liegen in $source."
  fi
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
      say "Melde dich an und füge deine Anlagen hinzu. Die InfluxDB ist schon eingetragen."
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
    hub)
      add update "Solarlog Hub aktualisieren"
      if [ -n "$(last_switch_backup)" ]; then add back "Zurück zum Exporter"; fi
      add logs "Letzte Meldungen des Hubs zeigen" ;;
    several)
      say "  Hier laufen mehrere Solarlog-Dienste. Das stellt das Skript nicht automatisch um."
      say "  Anleitung: $GUIDE" ;;
    other)
      say "  In dieser Compose-Datei ist kein Solarlog Exporter. Starte das Skript in dessen Ordner,"
      say "  oder für eine neue Installation in einem leeren Ordner." ;;
  esac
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
    back) back_to_exporter ;;
    update) update_hub ;;
    logs) show_logs ;;
    *) say "Diese Auswahl gibt es nicht." ;;
  esac
}

main () {
  title "Solarlog Hub: Installation und Umstieg"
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
