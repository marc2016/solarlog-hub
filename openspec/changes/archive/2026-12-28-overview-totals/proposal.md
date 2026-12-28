# Proposal

## Why

Issue #51. The overview shows every plant on its own. What all own plants produce and earn together has to be added up by hand.

## What Changes

- The overview shows above the plants the sum of all own plants: current power, and yield and revenue of today, the current month and the current year
- A new route returns these sums

## Capabilities

### Modified Capabilities

- `live-data`: sums over all own installations
- `web-ui`: these sums in the overview

## Impact

`src/totals.ts`, `src/http/routes/live.ts`, `web/src/components/OverviewTotals.tsx`, `web/src/pages/Overview.tsx`. No change to the configuration, stored data or public links.
