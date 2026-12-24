# Design

## Context

Existing folders differ: exporter 2 or Python version, adapted ports, extra services such as Grafana. The host only has a POSIX shell and Docker.

## Decisions

- **Swap the image, keep the file.** The hub is a drop-in replacement for exporter 2 with the same port, variables and `/data`. Changing only the `image:` line keeps every adaptation, and the unchanged service name keeps the volumes. The manual way with `docker-compose.migration.yml` replaces the whole file instead.
- **Override file for the Python version.** It lacks a port, a password and a volume. Compose merges `docker-compose.override.yml`, so the script need not insert lines into someone else's YAML.
- **Read `docker compose config`, not the YAML.** Compose resolves variables, overrides and short notations. The output holds secrets and is only searched, never shown.
- **Refuse instead of guess.** Own builds, own start commands, several exporters, InfluxDB 1 or a used `/data` lead to a reason and the guide.
- **Only the one service is started or stopped**, so InfluxDB and others keep running.

## Risks / Trade-offs

- After the switch the service may still be called `solarlog-exporter`. The guide says so.
- Going back restores the compose file from before the switch. Later edits are kept in a second backup.
