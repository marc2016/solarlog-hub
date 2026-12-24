# Proposal

## Why

Issue #35. With eleven plants it takes a while to find the right one in the overview, and from any other page the way to a plant leads through the overview.

## What Changes

- A search in the header of every page finds plants by name while typing and opens the chosen one
- It opens with a click, with `/` and with Ctrl+K (Cmd+K on a Mac), and works without a mouse

## Capabilities

### Modified Capabilities

- `web-ui`: quick search in the header

## Impact

`web/src/components/QuickSearch.tsx`, `web/src/search.ts`, `web/src/App.tsx`, styles, README. The API, stored data and configuration stay as they are.
