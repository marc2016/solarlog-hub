# Umstieg von solarlog-exporter

Der Hub übernimmt Anlagen, FTP-Passwörter, die InfluxDB-Verbindung und alle gespeicherten Daten.
Messungen, Tags und Felder in InfluxDB bleiben gleich, vorhandene Grafana-Dashboards laufen also weiter.

## Mit dem Installationsskript

In dem Ordner, in dem die Compose-Datei des Exporters liegt:

```bash
curl -fO https://raw.githubusercontent.com/marc2016/solarlog-hub/main/install.sh
sh install.sh
```

Das Skript zeigt, was es erkannt hat, und stellt nach Rückfrage um. In deiner Compose-Datei tauscht es nur das
Image des Exporters aus, eigene Anpassungen und weitere Dienste wie Grafana bleiben also erhalten. Der Dienst
behält seinen Namen, zum Beispiel `solarlog-exporter`. Bei der Python-Version legt es zusätzlich eine
`docker-compose.override.yml` mit Port, Passwort und Speicherort an.

**Mehrere Exporter in einer Datei:** Lief für jede Anlage ein eigener Container der Python-Version, ersetzt das
Skript alle durch einen Hub mit entsprechend vielen Anlagen. Die `docker-compose.yml` bleibt dabei unverändert. Die
neue `docker-compose.override.yml` startet den Hub und schaltet die alten Exporter ab. Voraussetzung ist, dass alle in
dieselbe Datenbank schreiben und jede Anlage einen eigenen `SOLAR_LOG_NAME` hat.

**Umzug auf einen anderen Rechner:** Hast du den Ordner von einem anderen Rechner kopiert, zeigt das Skript, unter
welcher Adresse die Exporter ihre InfluxDB suchen und ob dort eine antwortet. Beim Umstieg fragt es, ob der Hub diese
weiter nutzen soll, eine andere Adresse,
einen InfluxDB-Container auf diesem Rechner oder die InfluxDB aus der kopierten Compose-Datei. Stimmen die Pfade der Datenordner nicht mehr, bietet das
Menü an, sie anzupassen. Stoppe die alte InfluxDB, bevor du ihren Datenordner kopierst, sonst können Daten fehlen.

**`influxdb:latest`:** InfluxData hat angekündigt, unter `latest` InfluxDB 3 auszuliefern, das die Daten von
Version 2 nicht lesen kann. Trage in deiner Compose-Datei besser `influxdb:2` ein. Das Skript prüft die Version vor
dem Umstieg mehrerer Exporter.

**open-meteo-exporter:** Stehen in der Compose-Datei auch Dienste von
[open-meteo-exporter](https://github.com/marc2016/open-meteo-exporter), bietet das Menü nach dem Umstieg **Open-Meteo-Exporter
in den Hub übernehmen** an. Das geht auch, wenn der Umstieg schon länger her ist. Der Hub bekommt Koordinaten,
Messung und Namen aus ihren Einstellungen und schreibt das Wetter selbst weiter. Die Exporter werden in der
`docker-compose.override.yml` abgeschaltet. Das Skript ordnet sie über `SYSTEM_NAME`, `SOLAR_LOG_NAME` oder den Namen
des Dienstes einer Anlage zu. Findet es keine, nennt es die Koordinaten, und der Exporter läuft weiter. Trage sie dann
von Hand bei der Anlage ein, dazu die bisherige Messung und den bisherigen `SYSTEM_NAME`.

Startet der Hub nicht, bietet das Skript den Rückweg an. Später geht es mit **Zurück zum Exporter** im Menü.
Kann es eine Installation nicht umstellen, nennt es den Grund und ändert nichts. Dann helfen die folgenden Schritte.

## Von Hand: solarlog-exporter 2 (mit Weboberfläche)

Alles passiert in dem Ordner, in dem die `docker-compose.yml` des Exporters liegt. Der Ordner darf
nicht umbenannt werden, denn Docker leitet daraus die Namen der Volumes ab.

```bash
# 1. Alte Datei aufheben
cp docker-compose.yml docker-compose.exporter.yml

# 2. Neue Datei an ihre Stelle legen, die .env bleibt unverändert
curl -fo docker-compose.yml https://raw.githubusercontent.com/marc2016/solarlog-hub/main/examples/docker-compose.migration.yml

# 3. Umstellen: beendet den Exporter und startet den Hub mit denselben Volumes
docker compose up -d --remove-orphans
```

Hast du die alte Datei angepasst, etwa mit einem anderen Port oder einem Ordner mit Solar-Log-Dateien,
übernimm diese Zeilen in die neue Datei.

**So prüfst du, ob es geklappt hat:** Öffne `http://<host>:8080` und melde dich als `admin` mit demselben Passwort an.
Die Anlagen sind da, unter **Datenbanken** steht deine InfluxDB, und der letzte Import ist erfolgreich.

Beim ersten Start wandelt der Hub die `config.json` um und legt das Original als `config.v1.json`
daneben. Der Import macht beim letzten gespeicherten Datensatz weiter.

Ohne Compose, mit `docker run`: Beende den Exporter und starte `ghcr.io/marc2016/solarlog-hub:latest`
mit demselben Volume unter `/data`.

### Zurück zum Exporter

Nur nach dem Umstieg von Hand. Nach dem Umstieg mit dem Skript nimm dessen Menü.

```bash
docker compose run --rm --no-deps solarlog-hub cp /data/config.v1.json /data/config.json
cp docker-compose.exporter.yml docker-compose.yml
docker compose up -d --remove-orphans
```

Was du nach dem Umstieg im Hub geändert hast, geht dabei verloren. Die Daten in InfluxDB bleiben.

## Von Hand: Python-Version (nur `.env`)

Die Python-Version hatte keine gespeicherte Konfiguration. Der Hub liest ihre Variablen deshalb beim
ersten Start einmal aus der `.env` und legt daraus eine Anlage und eine Datenbank an:

| Variablen | Wird zu |
|---|---|
| `SOLAR_LOG_NAME` | Name der Anlage, ohne Angabe `PV-Anlage` |
| `FTP_HOST`, `FTP_USERNAME`, `FTP_PASSWORD`, `FTP_DIRECTORY` | FTP-Zugang der Anlage |
| `DIRECTORY` | Lokales Verzeichnis, wenn kein FTP-Zugang angegeben ist |
| `INFLUXDB_HOST`, `INFLUXDB_PORT`, `INFLUXDB_ORG`, `INFLUXDB_BUCKET`, `INFLUXDB_TOKEN` | Datenbank |

1. Ergänze `ADMIN_PASSWORD` in der `.env`.
2. **InfluxDB läuft schon an anderer Stelle:** Nimm
   [`docker-compose.existing-influxdb.yml`](../examples/docker-compose.existing-influxdb.yml) und ergänze beim
   Dienst `solarlog-hub` die Zeile `env_file: .env`.
   **InfluxDB läuft in derselben Compose-Datei:** Nimm
   [`docker-compose.migration.yml`](../examples/docker-compose.migration.yml) und trage bei `influxdb` das Volume
   ein, in dem deine Daten liegen.
3. Starte mit `docker compose up -d --remove-orphans`.

Lagen lokale Solar-Log-Dateien bisher unter `/data`, binde sie an anderer Stelle ein, zum Beispiel
unter `/solarlog`, und passe `DIRECTORY` an. `/data` gehört jetzt der Konfiguration des Hubs.

Daten aus InfluxDB 1.x werden nicht umgewandelt. Der Hub braucht InfluxDB 2.
