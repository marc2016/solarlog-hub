<p align="center">
  <img src="docs/logo.svg" width="120" alt="Logo von Solarlog Hub: sechs Waben um einen sonnengelben Kern">
</p>

<h1 align="center">Solarlog Hub</h1>

<p align="center">Alle Solar-Log-Anlagen an einem Ort: abrufen, speichern, ansehen.</p>

Solarlog Hub ist ein kleiner Server für zu Hause. Er holt regelmäßig die Daten deiner
[Solar-Log](https://www.solar-log.com/)-Geräte ab, legt sie in einer Datenbank ab und zeigt sie im Browser.

```mermaid
flowchart LR
  A[Solar-Log Hausdach] -- FTP --> H((Solarlog Hub))
  B[Solar-Log Scheune] -- FTP --> H
  H --> D[(InfluxDB)]
  H --> W[Weboberfläche]
  D --> G[Grafana]
```

- **Mehrere Anlagen:** Jede hat ihren eigenen FTP-Zugang und ihr eigenes Abfrageintervall. Liegen mehrere auf
  demselben FTP-Server, werden höchstens drei gleichzeitig abgefragt.
- **Weboberfläche:** Anlagen und Datenbank einrichten, Verbindung testen, aktuelle Leistung und Erträge ansehen.
- **Wetter und Prognose:** Bewölkung und Sonnenstrahlung zu jeder Tageskurve, dazu der erwartete Ertrag für heute und morgen.
- **Warnungen:** Eine E-Mail oder Pushover-Nachricht, wenn der Ertrag einbricht, ein Wechselrichter ausfällt, ein String schwächelt oder keine Daten mehr ankommen.
- **Monatsbericht:** Am Monatsanfang eine E-Mail mit Ertrag, Vergleich mit dem Vorjahr, Erlös und Störungen jeder Anlage.
- **Offen für weitere Datenbanken:** InfluxDB 2 ist die erste, andere lassen sich ergänzen.

Solarlog Hub ist der Nachfolger von [solarlog-exporter](https://github.com/marc2016/solarlog-exporter).
Vorhandene Daten und Einstellungen lassen sich übernehmen.

## So sieht es aus

**Übersicht:** alle Anlagen mit aktueller Leistung, Tagesertrag, kleinen Diagrammen für heute und den laufenden Monat und Stand des Imports, fremde Anlagen getrennt von den eigenen. Darüber steht ab zwei eigenen Anlagen ihre Summe: Leistung, Ertrag und Erlös für heute, den Monat und das Jahr.

![Übersicht der Anlagen mit Summe, aktueller Leistung, Tagesertrag und kleinen Diagrammen](docs/ui-overview.png)

**Anlage:** Leistungskurve für jeden Tag, Tageserträge der letzten 30 Tage und Werte je Wechselrichter.
Leistung und Spannung je String stehen als eigene Kurven darunter, so fallen Defekte und Schatten auf.
Danach folgen alle Jahre und die Monate mehrerer Jahre nebeneinander. Zeiträume, in denen Tage fehlen, sind schraffiert.
Trägst du die Einspeisevergütung ein, kommen Erlös und Stand der Amortisation dazu. Mit der Anlagenleistung
vergleicht sie den Ertrag je kWp mit deinen anderen und den beobachteten Anlagen. Mit dem Standort zeigt sie Bewölkung
und Sonnenstrahlung unter der Leistungskurve. Kommen Neigung und Ausrichtung dazu, vergleicht sie auch mit dem erwarteten
Ertrag und sagt den Ertrag für heute und morgen voraus. Zeigen die Module in verschiedene Richtungen, zum Beispiel nach
Ost und West, trägst du jede Dachfläche mit eigener Leistung, Neigung und Ausrichtung ein.
Verschattung und Schnee kennt die Prognose nicht. Dafür wird der Standort, auf etwa einen Kilometer gerundet, an
[Open-Meteo](https://open-meteo.com/) (frei für private Nutzung) und [PVGIS](https://re.jrc.ec.europa.eu/pvg_tools/de/)
gesendet. Ohne diese Angaben fragt der Hub dort nichts ab.

Unter **Standort** zeigt die Anlagenseite das Dach im Luftbild. Dort suchst du nach der Adresse, klickst auf das Dach und
übernimmst den Standort. Die Luftbilder sind offene Daten der Landesvermessung, in Nordrhein-Westfalen mit 10 cm und sonst
meist mit 20 cm je Bildpunkt. Für Bremen, Schleswig-Holstein und Orte außerhalb Deutschlands gibt es nur die Karte von
[OpenStreetMap](https://www.openstreetmap.org/copyright). Die Bilder lädt dein Browser direkt von diesen Diensten. Die Suche
und die Frage nach dem Bundesland schickt der Hub an [Nominatim](https://nominatim.org/), den Suchdienst von OpenStreetMap.

**Anlagendaten aus dem Solar-Log:** Der Hub liest bei jedem Import mit, was im Solar-Log über die Anlage steht:
Leistung, Modultyp, Anzahl der Module, Wechselrichter mit Strings, Ausrichtung und Inbetriebnahme. Fehlt die Anzahl
der Module, schätzt er sie aus Leistung und Modultyp. Leistung und Inbetriebnahme übernimmst du mit einem Klick.

Der **Datenbestand** zeigt, seit wann Daten gespeichert sind und welche Tage fehlen. Nächte zählen nicht als Lücke.
**Lücken nachladen** liest die Dateien der Tage mit Lücken noch einmal, sofern sie noch auf dem FTP-Server liegen.
Alle Anlagen im Vergleich stehen unter **Datenbestand** in der Übersicht.

**Erträge exportieren:** Unten auf der Anlagenseite lädst du Tages-, Monats- oder Jahreswerte als CSV-Datei herunter, etwa
für Abrechnung oder Steuer. Excel und LibreOffice öffnen sie mit deutschen Einstellungen direkt. Fehlen Tage, bleibt
der Ertrag leer, und Monate und Jahre nennen die Zahl der gespeicherten Tage. Der Erlös rechnet für alle Jahre mit der
heute eingetragenen Vergütung.

**Sicherungen des Solar-Log:** Lädt das Solar-Log auch Sicherungen auf den FTP-Server (`backup_….dat`, `config_….dat`),
stehen sie auf der Anlagenseite zum Herunterladen. Gesucht wird im Verzeichnis der Anlage. Nur Benutzer mit Schreibrecht
sehen sie, denn eine gesicherte Konfiguration kann Zugangsdaten enthalten.

**Schnellsuche:** Die Lupe oben auf jeder Seite, die Taste `/` oder Strg+K öffnet die Suche. Ein paar Buchstaben des
Namens und Enter führen zur Anlage.

![Anlagenseite mit Leistungskurve, Tageserträgen und Wechselrichtern](docs/ui-detail.png)

**Einrichten:** FTP-Zugang und Datenbanken trägst du in der Oberfläche ein und testest sie dort.

| Anlage | Datenbank | Auf dem Handy |
|---|---|---|
| <img src="docs/ui-installation-form.png" width="340" alt="Formular einer Anlage mit FTP-Zugang"> | <img src="docs/ui-database.png" width="340" alt="Formular einer InfluxDB mit erfolgreichem Verbindungstest"> | <img src="docs/ui-phone.png" width="170" alt="Anlagenseite auf dem Handy"> |

Die Bilder zeigen erfundene Beispieldaten.

## Schnellstart

Du brauchst Docker mit Compose. Am einfachsten geht es mit dem Installationsskript. Lade es in den Ordner deines
bisherigen solarlog-exporter oder in einen neuen, leeren Ordner:

```bash
curl -fO https://raw.githubusercontent.com/marc2016/solarlog-hub/main/install.sh
sh install.sh
```

Es listet auf, was es im Ordner und in Docker erkennt, und bietet in einem Menü an, was dazu passt: neu
installieren, vom Exporter umsteigen, aktualisieren oder zum Exporter zurückkehren. Vor jeder Änderung fragt es
nach und sichert die Dateien in `solarlog-hub-sicherung/`. Volumes und gespeicherte Daten löscht es nie.

Du lädst das Skript nur einmal: Bei jedem Start holt es sich selbst die neueste Fassung. Ohne Netz läuft die
vorhandene weiter, mit `HUB_UPDATE=no sh install.sh` bleibt sie in jedem Fall. Den Hub aktualisiert es nur, wenn du
das im Menü auswählst.

### Von Hand

Die Compose-Datei startet den Hub zusammen mit InfluxDB 2.

```bash
mkdir solarlog-hub && cd solarlog-hub
curl -fO https://raw.githubusercontent.com/marc2016/solarlog-hub/main/docker-compose.yml
curl -fo .env https://raw.githubusercontent.com/marc2016/solarlog-hub/main/.env.example
# In .env ADMIN_PASSWORD, INFLUXDB_PASSWORD und INFLUXDB_TOKEN setzen
docker compose up -d
```

Öffne `http://<host>:8080`, melde dich als `admin` mit dem `ADMIN_PASSWORD` an und klicke auf **Anlage hinzufügen**.
Die InfluxDB ist schon eingetragen. Nach dem Speichern startet der erste Import sofort.

### Anlagen ohne FTP-Zugang

Wähle als Quelle **Webseite des Solar-Log** und trage die Adresse ein. Das klappt bei älteren Geräten und bei
Anlagenseiten, die die Dateien des Solar-Log enthalten (`base_vars.js`, `min_day.js`, `days.js`). Ob das der Fall
ist, zeigt **Verbindung testen**. Geräte ab Firmware 3 bieten nur eine JSON-Schnittstelle, die der Hub noch nicht
liest. Mit **Fremde Anlage, nur zur Beobachtung** erscheint sie getrennt von deinen eigenen. Frag den Betreiber,
bevor du seine Anlage regelmäßig abrufst.

### Warnungen

Unter **Warnungen** trägst du ein, wohin Meldungen gehen, und schickst dir eine Testnachricht. Der Hub prüft jede
Stunde:

| Warnung | Wann | Voraussetzung |
|---|---|---|
| Ertrag zu niedrig | Drei Tage unter 60 % des erwarteten Ertrags | Leistung, Standort, Neigung und Ausrichtung |
| Schlechter als die anderen Anlagen | Drei Tage unter 60 % ihres Mittels je kWp | Leistung, dazu mindestens zwei weitere Anlagen mit Leistung |
| Wechselrichter liefert nichts | Zwei Stunden ohne Leistung, während die anderen Strom erzeugen | Mindestens zwei Wechselrichter |
| Schwacher String | Drei Tage unter 60 % der Leistung, die nach den anderen Strings zu erwarten ist | Mindestens zwei Strings und Daten aus den Wochen davor |
| Keine neuen Daten | Länger als 24 Stunden plus Abfrageintervall | Automatischer Import |

Für jede Störung kommt eine Meldung und später eine Entwarnung. Tage, an denen kaum Ertrag zu erwarten ist, zählen
nicht. Wie stark ein String sonst im Verhältnis zu den anderen ist, lernt der Hub aus 30 Tagen, die mindestens zwei
Wochen zurückliegen. Größe und Ausrichtung musst du nicht angeben. War ein String da schon defekt, zeigen es nur die
Kurven. Schnee und Schatten können trotzdem eine Warnung auslösen. Schwelle und Ein/Aus stellst du je Anlage ein, bei
fremden Anlagen sind Warnungen anfangs aus. Aktuelle Warnungen zeigt die Glocke oben auf jeder Seite, auch ohne Empfänger.

- **E-Mail:** Du brauchst die SMTP-Zugangsdaten eines Postfachs. Manche Anbieter verlangen dafür ein App-Passwort.
- **Pushover:** Lege auf [pushover.net](https://pushover.net/) eine Anwendung an und trage ihr Token und deinen
  Benutzerschlüssel ein. Name der Anlage und Text der Warnung gehen dann an Pushover.

<img src="docs/ui-alerts.png" width="600" alt="Seite Warnungen mit einem ausgefallenen Wechselrichter und den Empfängern">

### Monatsbericht

Mit **Monatsbericht per E-Mail schicken** unter **Warnungen** kommt am 1. des Monats ab 8 Uhr ein Bericht über den
Vormonat. Er geht an dieselben Empfänger wie die Warnungen, die du dafür nicht einschalten musst. Für jede eigene Anlage
nennt er:

- **Ertrag** und Änderung gegenüber demselben Monat im Vorjahr. Fehlen Tage, zählen nur die, für die beide Jahre Werte haben.
- **Erlös**, wenn die Einspeisevergütung eingetragen ist.
- **Störungen:** alle Warnungen des Monats mit Zeitraum und die Zahl der Tage ohne Ertrag.

**Letzten Monatsbericht senden** verschickt den Bericht über den Vormonat sofort. Klappt der Versand am 1. nicht, versucht
es der Hub bis zum 7. jede Stunde wieder.

### Benutzer

Unter **Benutzer** legst du weitere Zugänge mit eigenem Namen und Passwort an:

| Rechte | Darf |
|---|---|
| Lesen | Alle Anlagen, Datenbanken und Warnungen ansehen, aber nichts ändern und keinen Import starten |
| Lesen und schreiben | Alles, auch Benutzer verwalten |

Der Benutzer `admin` ist immer da und hat das `ADMIN_PASSWORD`. Hat jemand sein Passwort vergessen, setzt ein
Benutzer mit Schreibrechten ein neues.

### Öffentliche Links

Soll jemand nur eine Anlage sehen, öffne ihre Seite und klicke auf **Freigeben**. Wähle, wie lange der Link gilt, und
gib ihm auf Wunsch einen Namen. Er zeigt ohne Anmeldung Name, aktuelle Werte, Leistungskurven, Erträge und
Wechselrichter dieser Anlage. Standort, Erlös, Zugangsdaten und andere Anlagen bleiben verborgen. Wer den Link kennt,
kann ihn weitergeben. Mit **Widerrufen** endet er sofort.

**Freigeben** in der Übersicht erstellt einen Link für alle eigenen Anlagen, auch für später hinzugefügte. Beobachtete
Anlagen zeigt er nicht. Alle Links stehen unter **Benutzer**.

Der Link beginnt mit der Adresse, unter der du den Hub gerade geöffnet hast. Von außerhalb des Heimnetzes geht er nur,
wenn der Hub dort erreichbar ist (siehe [Sicherheit](#einstellungen)).

### Weitere Compose-Beispiele

| Datei | Wofür |
|---|---|
| [`docker-compose.yml`](docker-compose.yml) | Hub mit InfluxDB 2 |
| [`examples/docker-compose.existing-influxdb.yml`](examples/docker-compose.existing-influxdb.yml) | Nur der Hub, InfluxDB läuft schon |
| [`examples/docker-compose.grafana.yml`](examples/docker-compose.grafana.yml) | Grafana als Ergänzung |
| [`examples/docker-compose.migration.yml`](examples/docker-compose.migration.yml) | Umstieg von solarlog-exporter |

## Umstieg von solarlog-exporter

Installationsskript im Ordner des Exporters starten und **Auf Solarlog Hub umsteigen** wählen: Anlagen, Passwörter, Datenbank und gespeicherte Daten
bleiben erhalten. Die Schritte von Hand und der Weg zurück stehen in [docs/migration.md](docs/migration.md).

## Einstellungen

Anlagen, Datenbanken und Empfänger von Warnungen und Monatsbericht stehen in `/data/config.json`, Benutzer in `/data/users.json`, öffentliche Links in `/data/shares.json`. Alles wird in der Oberfläche bearbeitet. Nur der
Dienst selbst wird über Umgebungsvariablen eingestellt:

| Variable | Standard | Bedeutung |
|---|---|---|
| `ADMIN_PASSWORD` | – | Passwort des Benutzers `admin`. Ohne Passwort bleibt sie gesperrt, Importe laufen weiter. |
| `TIMEZONE` | `Europe/Berlin` | Zeitzone der Solar-Log-Uhr |
| `DATA_DIR` | `/data` | Ordner der Konfiguration, hier ein Volume einbinden |
| `HTTP_PORT` | `8080` | Port der Oberfläche |
| `TRUST_PROXY` | `false` | `true` hinter einem Reverse Proxy, damit Adresse und HTTPS erkannt werden |
| `VERBOSE` | `false` | Ausführliches Protokoll |

**Sicherheit:** `config.json` enthält FTP-Passwörter, Datenbank-Token und die Zugänge für E-Mail und Pushover im Klartext, lesbar nur für den
Benutzer des Containers. `users.json` enthält Passwörter nur als Hash, `shares.json` die öffentlichen Links. Schütze das Volume und seine Sicherungen. Die Oberfläche spricht nur HTTP. Für
den Zugriff von außerhalb des Heimnetzes gehört ein Reverse Proxy mit TLS davor.

## Datenbanken

Jede aktive Datenbank erhält die Daten aller Anlagen. Fällt eine aus, schreiben die anderen weiter, und
die ausgefallene holt den Rückstand beim nächsten Import nach. Live-Werte kommen aus der ersten aktiven.

InfluxDB 2 bekommt von jeder Anlage drei Messungen mit den Tags `system` (Name der Anlage), `inverter` und `group`:

| Messung | Felder |
|---|---|
| `solarlog_min` | `Pac`, `Eday`, `temperature` |
| `solarlog_min_strings` (mit Tag `string`) | `Pdc`, `Udc` |
| `solarlog_day` | `Eday`, `PacMax` |

Hat eine Anlage einen Standort, schreibt der Hub stündlich auch ihr Wetter, nach jedem Start das der letzten 90 Tage:

| Messung | Tag | Felder |
|---|---|---|
| `open_meteo` | `system` | `cloud_cover` (%), `direct_radiation`, `diffuse_radiation` (W/m²) |

Das ist das Format von [open-meteo-exporter](https://github.com/marc2016/open-meteo-exporter). Messung und `system` lassen
sich je Anlage ändern, damit vorhandene Reihen weiterlaufen.

Ein einfaches Grafana-Dashboard dazu liegt in [`docs/grafana.json`](docs/grafana.json).

**Eine weitere Datenbank ergänzen:** Implementiere `DatabaseDriver` aus
[`src/database/types.ts`](src/database/types.ts) in einem eigenen Ordner und trage den Treiber in
[`src/database/registry.ts`](src/database/registry.ts) ein. Das Formular in der Oberfläche entsteht aus den
Feldern, die der Treiber beschreibt. Vorlagen sind [`influxdb2`](src/database/influxdb2) und der
kleine Testtreiber in [`tests/memoryDatabase.ts`](tests/memoryDatabase.ts).

## Entwicklung

Voraussetzung ist Node.js 22.

```bash
npm ci
DATA_DIR=./data ADMIN_PASSWORD=dev npm run dev   # Server auf :8080
npm run dev:web                                  # Oberfläche mit Hot Reload auf :5173
npm run lint && npm test && npm run test:e2e
npm run screenshots                              # Bilder dieser README neu erzeugen
scripts/integration-test.sh                      # Image gegen eine echte InfluxDB 2
scripts/migration-test.sh                        # Umstieg von solarlog-exporter und zurück
scripts/install-test.sh                          # Installationsskript mit echten Containern
```

Wie aus einer Idee ein Issue, eine Spezifikation und ein Pull Request wird, steht in
[CONTRIBUTING.md](CONTRIBUTING.md).
