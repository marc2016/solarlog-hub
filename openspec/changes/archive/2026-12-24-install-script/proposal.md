# Proposal

## Why

Issue #14. Installing the hub or switching from solarlog-exporter takes several manual steps, and replacing the compose file loses local adaptations. One script, started in the folder of the existing exporter, shall show what is there and do the steps.

## What Changes

- `install.sh` lists what it detects and offers the matching actions in a menu
- Actions: new installation, switch from the exporter (version 2 and Python), update, back to the exporter, logs
- A test with real containers and a shell check in the pull request checks
- README and migration guide start with the script

## Capabilities

### New Capabilities
- `install-script`: detection, menu and actions of the script

### Modified Capabilities

None. The manual switch with the migration compose file stays as it is.

## Impact

`install.sh`, `scripts/install-test.sh`, `.github/workflows/ci.yml`, `README.md`, `docs/migration.md`.
