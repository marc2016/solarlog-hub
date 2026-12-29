# Backup files of the Solar-Log

## Why

Issue #61. Depending on its settings, a Solar-Log also uploads backups of its data and configuration to the FTP server. Getting at them takes an FTP client and the credentials the hub already has.

## What Changes

- The installation page lists the backups in the directory of the installation and downloads them
- `GET /api/installations/:id/backups` and `GET /api/installations/:id/backups/:name`
- Only for users with `write`, since a backup of the configuration may contain credentials

## Capabilities

### New Capabilities

- `backup-files`: which files count as backups, their list and download

### Modified Capabilities

- `web-ui`: section on the installation page
- `admin-auth`: users with `read` cannot get backups

## Impact

Reads only. No change to the stored data or to `config.json`.
