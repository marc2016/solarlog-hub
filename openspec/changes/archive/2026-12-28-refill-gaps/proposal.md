# Refill gaps in the stored data

## Why

Issue #53. An import reads from the last stored day on. Days missing before that stay empty for good, even while their files are still on the FTP server.

## What Changes

- A button in the stored data of an installation reads the files of the days with gaps again and stores them
- Only the files of these days are read, and every database gets its own gaps filled
- The section shows on how many days data was added
- `POST /api/installations/:id/refill` starts it; the import status reports it

## Capabilities

### Modified Capabilities

- `import-scheduling`: refill next to imports, its trigger and its status
- `solarlog-data-source`: which files a refill reads
- `web-ui`: button and result in the stored data of an installation

## Impact

No change to the stored format or to `config.json`. The status API gets two more fields.
