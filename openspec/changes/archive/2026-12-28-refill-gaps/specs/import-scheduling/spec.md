## ADDED Requirements

### Requirement: Refill of gaps
A refill SHALL read the files of the days with gaps of one installation again and store their points. Days with gaps are the days before today that the data coverage reports as missing, as yield only or with an interruption.

#### Scenario: Files are still there
- **WHEN** 2 to 4 May 2024 are missing, their files are on the FTP server and the user starts a refill
- **THEN** the records and daily yields of these days are stored

#### Scenario: Nothing is missing
- **WHEN** no database has a gap
- **THEN** the refill succeeds without contacting the source

### Requirement: Refill trigger
`POST /api/installations/:id/refill` (authenticated) SHALL start a refill right away and respond `202`, also for a disabled installation. While an import or a refill of that installation is running, it SHALL respond `409` and start nothing. An unknown id SHALL return `404`.

#### Scenario: Import is running
- **WHEN** an import of `Dach` is running and the user starts a refill
- **THEN** the response is `409`

### Requirement: Refill per database
A refill SHALL determine the gaps of every enabled database by itself and SHALL store in each only points of its own days with gaps. A failing database SHALL be reported with its error and SHALL NOT stop the others.

#### Scenario: Two databases with different gaps
- **WHEN** 2 May is missing in database `A` only and 5 May in database `B` only
- **THEN** `A` gets the points of 2 May and `B` those of 5 May

### Requirement: Refill and scheduled imports
A refill SHALL NOT change `lastRun` and `lastSuccessAt`. The next scheduled import SHALL keep its time, or start right after the refill if that time has passed.

#### Scenario: Failed refill
- **WHEN** the FTP server refuses the connection during a refill
- **THEN** the refill is reported as failed, and the last import still counts as successful

### Requirement: Refill status
The import status SHALL report `running: true` during a refill as well, and `refilling` to tell it from an import. It SHALL report the result of the last refill since the start as `lastRefill`, or `null`.

#### Scenario: During a refill
- **WHEN** a refill of `Dach` is running
- **THEN** its status has `running: true` and `refilling: true`

### Requirement: Refill result
`lastRefill` SHALL hold start and end time, error message, files read, files that could not be read and, per database, the days with gaps, the days on which data was added, the points written and the error. Data SHALL count as added when a minute record was stored in an hour without one, or a daily yield on a day without one.

#### Scenario: Some files are gone
- **WHEN** 3 days are missing and only the file of one of them still exists
- **THEN** `lastRefill` reports 3 days with gaps and 1 day with added data

#### Scenario: File without new records
- **WHEN** a day has an interruption and its file holds only the records already stored
- **THEN** the day does not count as a day with added data
