# Design

## Context

Two older generations exist: solarlog-exporter 2 (Node.js, `config.json` version 1 in the volume `exporter-data`) and the Python version (environment variables only).

## Decisions

- **Same folder, same volume names.** Compose derives volume names from the folder and the key in the file. Replacing the file in place therefore keeps both volumes without copying data.
- **One migration file for both generations.** It passes the whole `.env` to the hub, which covers the Python variables, and mounts `exporter-data`, which covers the exporter's `config.json`.
- **Upgrade on load with a backup** (`config.v1.json`). To go back, restore the backup and the old compose file.

## Risks / Trade-offs

- The exporter cannot read the version 2 file, so going back needs the backup step. The guide describes it.
- Data in InfluxDB 1.x is not converted. The last Python version already needed InfluxDB 2.
