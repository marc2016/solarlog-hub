# Proposal

## Why

Issue #43. The page of an installation shows single days and the last 30 days. Whether a month or a year was good can only be told next to the same period of other years.

## What Changes

- A chart with one bar per stored year, for the whole year or for one month of every year
- A chart with the twelve months and several years side by side; the years can be selected
- Months and years with missing days, and those that are still running, are marked with the number of stored days
- A new route returns the yields per month and year

## Capabilities

### Modified Capabilities

- `live-data`: monthly and yearly yields
- `web-ui`: comparison of years and months

## Impact

`src/history.ts`, `src/http/routes/live.ts`, `web/src/components/HistorySection.tsx`, `web/src/components/GroupedBars.tsx`. No change to the driver contract, the configuration or stored data.
