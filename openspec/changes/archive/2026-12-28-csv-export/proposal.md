# Proposal

## Why

Issue #54. For billing or taxes the owner needs the yields as a table. So far the hub only shows them in the browser.

## What Changes

- The yields of an installation can be downloaded as a CSV file, per day, month or year, for all years or a single one
- The file has the yield, the yield per inverter, the revenue when a feed-in tariff is entered, and how many days are stored
- The installation page gets a section for the download

## Capabilities

### New Capabilities

- `csv-export`: content and format of the file

### Modified Capabilities

- `web-ui`: section for the download on the installation page

## Impact

One new route that only reads. Stored data and `config.json` stay as they are.
