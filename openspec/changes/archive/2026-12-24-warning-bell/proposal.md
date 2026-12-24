# Proposal

## Why

Issue #28. The overview shows every current warning as a box above the plants. With several warnings the plants move out of sight, and on the other pages the warnings are not visible at all.

## What Changes

- A bell in the header of every page shows the number of current warnings and opens a list of them
- The overview no longer shows the warnings itself
- The installation page and the warnings page stay as they are

## Capabilities

### Modified Capabilities

- `web-ui`: bell in the header instead of boxes in the overview

## Impact

`web/src/components/AlertBell.tsx`, `web/src/App.tsx`, `web/src/pages/Overview.tsx`, styles, README pictures. The API, stored data and configuration stay as they are.
