# Proposal

## Why

Issue #4. Existing setups run solarlog-exporter from a compose file. Moving to the hub must keep installations, passwords, the InfluxDB connection and all stored data.

## What Changes

- Compose examples for the common setups
- A compose file that takes the place of the exporter's file
- The hub upgrades the exporter's `config.json` and keeps a backup
- The hub still reads the environment variables of the Python version on first start
- A guide, including the way back

## Capabilities

### New Capabilities
- `upgrade`: compose examples and the move from solarlog-exporter

### Modified Capabilities

None.

## Impact

`docker-compose.yml`, `examples/`, `docs/migration.md`, `src/config/`.
