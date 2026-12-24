# Proposal

## Why

Issue #24. The web interface shows current values but not what is stored: since when there is data and whether some of it is missing. A gap in old data is only found by accident in a dashboard.

## What Changes

- New answer per plant: first and last record, days with data, missing days, interruptions during the day, days with only a daily yield
- The installation page shows this as years and months at a glance, with a list of the gaps
- A page compares the stored data of all plants
- Two more read methods in the database contract

## Capabilities

### Modified Capabilities

- `live-data`: coverage of the stored data
- `web-ui`: section on the installation page and page for all plants

## Impact

`src/coverage.ts`, `GET /api/installations/:id/coverage`, `Database.firstRecord` and `Database.recordedHours`, `web/src/pages/Data.tsx`, `web/src/components/CoverageSection.tsx`. Stored data and configuration stay as they are.
