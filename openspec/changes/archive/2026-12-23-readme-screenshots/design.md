# Design

## Decisions

- The pictures reuse the API stub of the UI tests with a fixed clock, so no Solar-Log, database or real data is involved and a rerun gives the same content.
- The script has its own Playwright configuration, so `npm run test:e2e` never rewrites files in `docs/`.
