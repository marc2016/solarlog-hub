# solarlog-data-source Specification

## Purpose

How Solarlog Hub finds and reads the files of a Solar-Log over FTP.

## Requirements

### Requirement: FTP source
For an installation of source type `ftp`, the service SHALL fetch the export files from the installation's directory on its FTP host and port (default 21). It SHALL log in with the installation's username and password, or anonymously when these are empty, and SHALL read the files as ISO-8859-1 text.

#### Scenario: Files fetched over FTP
- **WHEN** an import runs for an installation with host `solarlog.local` and directory `/data`
- **THEN** the service lists `/data` on that FTP server and downloads `base_vars.js` and the selected data files from it

#### Scenario: Installations use separate servers
- **GIVEN** installation `Dach` uses host `10.0.0.5` and installation `Scheune` uses host `10.0.0.6`
- **WHEN** both are imported
- **THEN** each import connects only to its own host with its own credentials

#### Scenario: Umlauts decoded correctly
- **WHEN** `base_vars.js` contains the ISO-8859-1 byte for `ü` in a group name
- **THEN** the parsed group name contains `ü`

### Requirement: Local directory source
For an installation of source type `local`, the service SHALL read the export files from the configured local directory, with the same file selection and encoding as the FTP source.

#### Scenario: Files read from disk
- **WHEN** an import runs for a `local` installation with directory `/import/anlage1`
- **THEN** the service reads `/import/anlage1/base_vars.js` and the selected data files from the local file system

### Requirement: Minute file selection
An import SHALL read every minute file whose name matches `minYYMMDD.js` and whose date (in `TIMEZONE`) is on or after the calendar day of the last stored record. This includes the file for today. Files SHALL be read in ascending date order. Other `min*.js` names SHALL be ignored.

#### Scenario: Files from the last record day onward
- **GIVEN** the last stored record is at 2021-03-01 14:00 Europe/Berlin
- **WHEN** the directory contains `min210228.js`, `min210301.js` and `min210302.js`
- **THEN** `min210301.js` and `min210302.js` are read, in that order, and `min210228.js` is not

#### Scenario: Non-matching minute names ignored
- **WHEN** the directory contains `min_cur.js`, `min_210301.js` and `min_day.js`
- **THEN** none of them is treated as a minute file

#### Scenario: Today's file is imported
- **WHEN** the directory contains the minute file for the current date
- **THEN** it is read, so data from today is stored within one poll interval

### Requirement: Day file selection
Every import SHALL read all day files: `min_day.js`, `days.js`, `days_hist.js`, and any other file matching `days*.js`. The history files `days*.js` SHALL be read before the minute files, and `min_day.js` after them.

#### Scenario: Day files always read
- **WHEN** the directory contains `days.js`, `days_hist.js`, `min_day.js` and `months.js`
- **THEN** the first three are read as day files and `months.js` is ignored

### Requirement: Missing config file
An import SHALL fail with a clear error when `base_vars.js` cannot be read from the source, and SHALL NOT write any data.

#### Scenario: base_vars.js missing
- **WHEN** the source directory has no `base_vars.js`
- **THEN** the import ends with an error mentioning `base_vars.js` and nothing is written to any database

### Requirement: Unreadable data files are skipped
When a single data file cannot be downloaded or read, the service SHALL log it and go on with the remaining files.

#### Scenario: One file fails
- **WHEN** downloading `min210301.js` fails with an FTP permission error and `min210302.js` is readable
- **THEN** an error naming `min210301.js` is logged and the data from `min210302.js` is still imported

### Requirement: Reading over HTTP
For the source `http`, the import SHALL read the same files as over FTP. It SHALL look for minute files by their date, from today back to the day of the last stored record, and SHALL stop after 31 days in a row without a file. It SHALL send one request at a time.

#### Scenario: Regular import
- **WHEN** the last stored record is from yesterday
- **THEN** only the minute files of yesterday and today are looked for

#### Scenario: Web page instead of an error
- **WHEN** the server answers with an HTML page for a file that does not exist
- **THEN** the file counts as missing

#### Scenario: Server error
- **WHEN** the server answers with status 503
- **THEN** the import fails with that status, and the next import starts at the same record
