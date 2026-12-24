# Proposal

## Why

Issue #41. The install script changes often, and an old copy lacks actions and fixes. Users had to download it again before every run.

## What Changes

- On start the script replaces itself by the version on `main` and continues with it

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `install-script`: the script keeps itself up to date

## Impact

`install.sh`, `scripts/self-update-test.sh`, `.github/workflows/ci.yml`, `README.md`.
