# Proposal

## Why

Issue #33. The table of all plants shows the last record, but the reader has to work out which plants stopped delivering and for how long.

## What Changes

- New column "Keine Daten seit" with the number of days for plants without current data

## Capabilities

### Modified Capabilities

- `web-ui`: stored data of all installations

## Impact

`web/src/pages/Data.tsx`. The API already returns the last record.
