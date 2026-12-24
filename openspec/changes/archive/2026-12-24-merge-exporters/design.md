# Design

## Decisions

- **Only an override file.** It adds the hub and puts the exporters into a profile, so Compose no longer starts them. Removing their blocks from the compose file could break anchors and comments. Going back means deleting the override.
- **Seed `config.json` in the exporter's version 1 format.** A one-off container of the hub image writes it from the JSON output of Compose, before the first start. Every hub upgrades and validates that format, so the script does not depend on the current one. The JSON holds passwords and goes through stdin only. A config that a hub already used is kept.
- **Exporter containers are removed, not only stopped**, because `restart: always` would bring them back. They hold no data.
- **The InfluxDB image is inspected** for its version. `influxdb:latest` is announced to become InfluxDB 3, which cannot read version 2 data.
- **Exporters without FTP access are left out**, because the last Python version imported by FTP only.

## Risks / Trade-offs

- The old services stay in the compose file until the user removes them.
- Different target databases are refused, since the hub writes every plant to every database.
