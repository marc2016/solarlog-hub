# Proposal

## Why

Issue #15. A failed inverter, a dirty plant or a broken FTP access stays unnoticed until someone looks at the web interface. The user wants a message when something deviates strongly.

## What Changes

- The hub checks every plant once an hour against four rules: yield too low, worse than the other plants, inverter without output, no new data
- Each new problem leads to one message by e-mail and/or Pushover, and to one more when it is over
- Recipients are set up in the web interface, with a test message for each channel
- Warnings can be switched off per plant, and the threshold is adjustable
- Current warnings are shown in the web interface, also without recipients
- `config.json` version 6 with an automatic upgrade

## Capabilities

### New Capabilities

- `alerts`: rules, messages, recipients

### Modified Capabilities

- `installation-config`: warning settings of a plant
- `web-ui`: warnings page and current warnings

## Impact

`src/alerts/`, `GET /api/alerts`, `GET/PUT /api/notifications`, `POST /api/notifications/test`, `web/src/pages/Alerts.tsx`. New dependency `nodemailer` (no dependencies of its own). New file `alerts.json` in `DATA_DIR`. New outgoing connections to the configured mail server and to `api.pushover.net`, only when set up.
