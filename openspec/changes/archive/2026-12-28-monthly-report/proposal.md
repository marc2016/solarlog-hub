# Proposal

## Why

Issue #52. The hub sends warnings by e-mail, but how a month went is only visible to those who open the UI. The owner wants a report by e-mail at the start of each month.

## What Changes

- On the first of a month the hub sends a report about the previous month: yield, comparison with the same month of the year before, revenue and problems of each own plant
- The report has its own switch and uses the mail server and the recipients of the warnings
- The hub remembers warnings that have ended, so that the report can name them
- A button sends the last report at once

## Capabilities

### New Capabilities

- `monthly-report`: content, time and delivery of the report

### Modified Capabilities

- `alerts`: ended warnings are kept
- `web-ui`: switch and button on the warnings page

## Impact

`config.json` gets version 9 (`notifications.email.monthlyReport`). `alerts.json` gets the ended warnings. New file `report.json` with the last month that was sent.
