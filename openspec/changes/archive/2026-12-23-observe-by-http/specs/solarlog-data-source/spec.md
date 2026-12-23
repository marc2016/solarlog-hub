## ADDED Requirements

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
