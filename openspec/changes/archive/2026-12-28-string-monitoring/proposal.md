# Proposal

## Why

Issue #55. The hub stores DC power and voltage per string but shows them nowhere. A broken or shaded string hardly stands out, because the plant as a whole still delivers.

## What Changes

- The installation page shows power and voltage per string for any day
- New warning for a string that is weak compared with the others and with its own past
- Two more read methods in the database contract

## Capabilities

### Modified Capabilities

- `live-data`: curves per string
- `alerts`: rule for weak strings
- `web-ui`: section on the installation page

## Impact

`Database.strings`, `Database.dailyStringPower`, `GET /api/installations/:id/strings`, `src/alerts/strings.ts`, `web/src/components/StringSection.tsx`. Stored data and configuration stay as they are. Public links do not show strings.
