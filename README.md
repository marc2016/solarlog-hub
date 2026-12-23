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

- **Mehrere Anlagen:** Jede hat ihren eigenen FTP-Zugang und ihr eigenes Abfrageintervall.
- **Weboberfläche:** Anlagen und Datenbank einrichten, Verbindung testen, aktuelle Leistung und Erträge ansehen.
- **Offen für weitere Datenbanken:** InfluxDB 2 ist die erste, andere lassen sich ergänzen.

Solarlog Hub ist der Nachfolger von [solarlog-exporter](https://github.com/marc2016/solarlog-exporter).
Vorhandene Daten und Einstellungen lassen sich übernehmen.

> **Stand:** Der Neuaufbau läuft gerade. Was geplant ist, steht in den
> [Issues](https://github.com/marc2016/solarlog-hub/issues).
