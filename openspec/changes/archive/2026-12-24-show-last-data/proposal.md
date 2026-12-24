# Proposal

## Why

Issue #26. When a Solar-Log stops uploading, its files are still read without an error, but the overview only says that there are no values from the last 24 hours. This looks as if the hub could not read the files.

## What Changes

- The overview shows when the last data of such an installation came, or that nothing is stored yet

## Capabilities

### Modified Capabilities

- `live-data`: the current values carry the time of the newest stored record, however old
- `web-ui`: the overview shows that time when there are no current values

## Impact

`src/live.ts`, `web/src/pages/Overview.tsx`. No change to the configuration or to stored data.
