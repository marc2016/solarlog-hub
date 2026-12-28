## ADDED Requirements

### Requirement: Files of a refill
A refill SHALL read `base_vars.js`, the daily history (`days*.js`) and only those minute files whose date is a day with a gap. The limit of connections per FTP server SHALL apply to it as to an import. For the source `http`, it SHALL look for minute files only on the days with gaps, and SHALL give up on a gap after 31 days in a row without a file.

#### Scenario: One missing day in a large directory
- **WHEN** the directory holds 1000 minute files and only 2 May 2024 is missing
- **THEN** `min240502.js` is the only minute file that is read

#### Scenario: Two gaps over HTTP
- **WHEN** a gap of 40 days without files is followed by an older gap whose file exists
- **THEN** the file of the older gap is read
