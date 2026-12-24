# Proposal

## Why

Issue #7. The user wants to observe plants to which there is no FTP access, for example a neighbour's.

## What Changes

- New source type `http`: the address of a Solar-Log web page that holds the same files as the FTP export
- Installations can be marked as observed and then appear in their own section of the overview
- `config.json` version 4 with an automatic upgrade

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `installation-config`: source `http`, observed flag
- `solarlog-data-source`: reading over HTTP
- `web-ui`: form and overview

## Impact

`src/source/{http,open}.ts`, `src/config/schema.ts`, `web/src/pages/{InstallationForm,Overview}.tsx`.
