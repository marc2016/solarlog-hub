# Proposal

## Why

Issue #31. The overview shows the current power and today's yield as numbers only. How the day and the month are going can only be seen on the page of each plant.

## What Changes

- Each plant in the overview gets a small curve of today's power and a small bar chart of the daily yields of the current month

## Capabilities

### Modified Capabilities

- `web-ui`: small charts in the overview

## Impact

`web/src/components/OverviewCharts.tsx`, `web/src/pages/Overview.tsx`. The charts use the existing `power` and `yield` routes. No change to the API, the configuration or stored data.
