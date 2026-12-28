# import-scheduling Specification

## Purpose

When imports run, how manual imports are started, and how imports behave on errors.

## Requirements

### Requirement: Process settings from environment
The service SHALL read its process settings from environment variables, and from a `.env` file in the working directory when one exists. The defaults SHALL be: `DATA_DIR=/data`, `HTTP_PORT=8080`, `TIMEZONE=Europe/Berlin`, `VERBOSE=false`. Installations are covered by `installation-config`, databases by `databases`.

#### Scenario: Defaults applied
- **WHEN** the service starts with no process variables set
- **THEN** it listens on port 8080, stores its configuration in `/data` and parses timestamps as Europe/Berlin

#### Scenario: Invalid time zone
- **WHEN** `TIMEZONE` is `Mars/Base`
- **THEN** the service logs a configuration error and exits with a non-zero code

### Requirement: Independent polling per installation
For every enabled installation, the service SHALL run an import right after start-up (or right after the installation is enabled or created), then start the next import the installation's poll interval after the previous one has finished. Imports of the same installation SHALL never overlap. Different installations SHALL be polled independently of each other.

#### Scenario: Normal cycle
- **WHEN** installation `Dach` has a 600 s interval and its import started at 12:00 and took 30 s
- **THEN** its next import starts at about 12:10:30

#### Scenario: Slow import
- **WHEN** an import of `Dach` is still running when its interval would elapse
- **THEN** no second import of `Dach` is started in parallel

#### Scenario: One slow installation does not delay another
- **WHEN** the FTP server of `Scheune` hangs for minutes
- **THEN** imports of `Dach` still run on their own schedule

#### Scenario: Disabled installation
- **WHEN** an installation is disabled
- **THEN** it is not polled until it is enabled again; an import already running finishes normally

### Requirement: Configuration changes apply without restart
When an installation is created, changed, enabled, disabled or deleted, the service SHALL adjust its schedule right away. A changed installation SHALL use its new settings from its next import on. A deleted installation SHALL get no further imports. Its data already stored SHALL be left untouched.

#### Scenario: Interval changed
- **WHEN** the interval of `Dach` is changed from 600 s to 300 s while it is idle
- **THEN** its next import is planned 300 s after its last import finished, or straight away if that time has passed

#### Scenario: Installation deleted
- **WHEN** installation `Scheune` is deleted
- **THEN** no further imports of `Scheune` run and its stored points remain

### Requirement: Import failures do not stop the service
A failed import SHALL be logged with its error and recorded in that installation's status. The service SHALL go on with that installation's next scheduled import and with all other installations. Only an invalid process setting at start-up ends the process.

#### Scenario: FTP unreachable
- **WHEN** the FTP server of `Dach` refuses the connection during an import
- **THEN** the error is logged, the status of `Dach` shows the import as failed, and the process keeps running and tries again after the interval

### Requirement: Import status per installation
For each installation, the service SHALL keep `running`, `lastRun`, `lastSuccessAt` and `nextRunAt`. `lastRun` SHALL hold start and end time, result (`success` or `error`), error message, files read, points written and last stored record time. Times SHALL be ISO-8601 UTC. `lastRun` SHALL be `null` until the first import of the installation has finished.

#### Scenario: After a successful import
- **WHEN** the last import of `Dach` read 3 files and wrote 1440 points without error
- **THEN** its status shows result `success`, files read 3, points written 1440, and `lastSuccessAt` equal to that run's end time

#### Scenario: After a failed import
- **WHEN** the last import of `Dach` failed with "connect ECONNREFUSED"
- **THEN** its status shows result `error` with that message, and `lastSuccessAt` still holds the earlier successful run

#### Scenario: Before the first import
- **WHEN** an installation was just created and its first import is still running
- **THEN** its status has `running: true` and `lastRun: null`

### Requirement: Status API
The status SHALL be available through the authenticated API: one installation's at `GET /api/installations/:id/status` and all installations' at `GET /api/status`. An unknown id SHALL return `404`.

#### Scenario: All installations
- **WHEN** two installations exist and the UI calls `GET /api/status`
- **THEN** the response holds one status entry per installation, keyed by id

### Requirement: Manual import trigger
`POST /api/installations/:id/import` (authenticated) SHALL start an import of that installation right away and respond `202`. When an import of that installation is already running, it SHALL respond `409` and SHALL NOT start another one. A manual import SHALL also work for a disabled installation. After a manual import of an enabled installation, its next scheduled import SHALL be planned one interval after it finishes. An unknown id SHALL return `404`.

#### Scenario: Trigger while idle
- **WHEN** no import of `Dach` is running and the user triggers an import
- **THEN** the response is `202` and an import of `Dach` starts

#### Scenario: Trigger while busy
- **WHEN** an import of `Dach` is running and the user triggers an import
- **THEN** the response is `409` and only one import of `Dach` runs

### Requirement: Health endpoint
`GET /health` SHALL respond `200` with `{"status":"ok"}` without authentication while the process is running and not shutting down, whatever the result of the last imports. It SHALL NOT reveal installation names or settings.

#### Scenario: Liveness
- **WHEN** a client without a session calls `GET /health` on a running service
- **THEN** it receives `200` and `{"status":"ok"}`

### Requirement: Logging
The service SHALL log to stdout, prefixing import messages with the installation name. With `VERBOSE=true` it SHALL also log debug details, such as each file read and each batch written. Passwords and tokens SHALL never be logged.

#### Scenario: Verbose off
- **WHEN** `VERBOSE` is unset and an import of `Dach` succeeds
- **THEN** one summary line for `Dach` with files read and points written is logged, without per-file lines

### Requirement: Graceful shutdown
On SIGTERM or SIGINT the service SHALL stop scheduling imports and stop accepting HTTP requests. It SHALL wait up to 30 s for running imports to finish, then close its connections and exit with code 0.

#### Scenario: Stop while idle
- **WHEN** `docker stop` sends SIGTERM while no import is running
- **THEN** the process exits with code 0 within a few seconds

#### Scenario: Stop during import
- **WHEN** SIGTERM arrives while an import is writing
- **THEN** the service waits for the import to finish (at most 30 s) before it exits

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
