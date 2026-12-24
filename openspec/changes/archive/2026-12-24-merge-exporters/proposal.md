# Proposal

## Why

Issue #18. The Python version handled one plant per container, so real setups hold many exporters in one compose file. The install script refuses them, although the hub was built to replace exactly this.

## What Changes

- The script moves all Python exporters of a compose file into one hub
- The list names their plants, the database and where InfluxDB keeps its data, and says when no container exists
- The InfluxDB version is checked before the move, whatever the tag says

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `install-script`: several exporters are moved instead of refused

## Impact

`install.sh`, `scripts/install-test.sh`, `docs/migration.md`.
