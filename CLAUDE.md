# Solarlog Hub

Follow the workflow in CONTRIBUTING.md: issue, OpenSpec change, code, archive, pull request with `Closes #<n>`.
Every request becomes a GitHub issue, even when it is not worked on yet.

- UI texts, README, guides and issues are German; code, comments, specs and logs are English.
- `tests/golden/*.json` is a fixed reference for stored data. Never change it to make a test pass.
- Never change released names: measurements, tags and fields in `src/model.ts`, driver `type`s, keys in `config.json`.
  A change to the config format needs a new version with an upgrade in `src/config/upgrade.ts`.
- Database code belongs in a driver under `src/database/<type>/`. The rest only uses `src/database/types.ts`.
- Secrets never appear in API answers, logs or notices.
- Checks: `npm run lint`, `npm test`, `npm run test:e2e`, `openspec validate --all --strict`.
