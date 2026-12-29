# backup-files Specification

## Purpose

How the backups that a Solar-Log uploads next to its data are found and downloaded.

## Requirements

### Requirement: List of backups
`GET /api/installations/:id/backups` SHALL return the backups in the directory of an installation with source `ftp` or `local`: name, kind (`data` or `config`), size in bytes and date, newest first. Backups are the files ending in `.dat` whose name contains `backup` (data) or `config` (configuration). The date SHALL be the one in the file name, else the day of the last change, else `null`. For the source `http` the response SHALL be `400`.

#### Scenario: Directory of a Solar-Log
- **WHEN** the directory holds `base_vars.js`, `backup_data_13.01.19.dat`, `config_1a2b.dat` and `config_1a2b.part`
- **THEN** the list contains `backup_data_13.01.19.dat` with the date 2019-01-13 and `config_1a2b.dat`, and nothing else

### Requirement: Download of a backup
`GET /api/installations/:id/backups/:name` SHALL return the file unchanged, to be saved under its name. A name that is not one of a backup or contains a path or control characters SHALL be answered with `404` without contacting the source, and so SHALL a file that cannot be read.

#### Scenario: Binary file
- **WHEN** a backup contains every possible byte value
- **THEN** the downloaded file has the same bytes

#### Scenario: Other file of the directory
- **WHEN** `base_vars.js` or `../backup.dat` is requested
- **THEN** the response is `404`

### Requirement: Access to the source
Listing and downloading SHALL only read. They SHALL count towards the limit of connections per FTP server, SHALL wait at most 30 s for a free one and SHALL NOT retry. Failures SHALL be answered with `502` and a reason without credentials.

#### Scenario: Imports use all connections
- **WHEN** no connection becomes free within 30 s
- **THEN** the response is `502` and says that the FTP server is busy with imports
