# Proposal

## Why

Issue #20. The install script takes the InfluxDB address from the exporters' variables. After a move the InfluxDB can have another address, which could not be given.

## What Changes

- The switch of several exporters asks which InfluxDB to use, including an address to be entered and running containers
- The address, token, organisation and bucket are checked before anything changes

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `install-script`: another InfluxDB address can be entered

## Impact

`install.sh`, `scripts/install-test.sh`, `docs/migration.md`.
