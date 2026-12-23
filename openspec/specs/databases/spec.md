# databases Specification

## Purpose

How any number of databases is configured and supplied with data, independent of their type.

## Requirements

### Requirement: List of databases
The service SHALL store a list of databases. Each SHALL have a stable id, a type, a unique name (1–64 characters), an enabled flag and the settings its type asks for. Every enabled database SHALL receive the data of all installations.

#### Scenario: Two databases
- **WHEN** two enabled databases are configured and `Dach` is imported
- **THEN** both hold the points of `Dach`

#### Scenario: Disabled database
- **WHEN** a database is disabled
- **THEN** imports do not contact it

### Requirement: Drivers describe their settings
Each database type SHALL be implemented by one driver that names its type, its label and its settings fields (key, label, kind, required, hint). Validation, secret handling and the form in the UI SHALL follow that description, so that adding a type needs no change to the configuration, the API, the import or the UI. `GET /api/database-types` SHALL return the descriptions.

#### Scenario: New type
- **WHEN** a driver for another database is registered
- **THEN** databases of that type can be created, tested, written to and read from without further changes

#### Scenario: Unknown type
- **WHEN** a database with an unknown type is saved
- **THEN** the request is rejected with `400` naming the field `type`

### Requirement: Database API
Behind authentication, the service SHALL offer `GET/POST /api/databases` and `GET/PUT/DELETE /api/databases/:id`. The type of an existing database SHALL NOT be changeable. Changes SHALL apply from the next import on, without a restart. Deleting a database SHALL only remove its settings, never its data.

#### Scenario: Changed bucket
- **WHEN** the bucket of a database is changed while the service runs
- **THEN** the next import of every installation writes to the new bucket

### Requirement: Database secrets are write-only
The API SHALL never return secret settings. It SHALL list the keys of the secrets that are set. A secret left out of a save request SHALL be kept, and an empty value SHALL clear it.

#### Scenario: Saving without touching the token
- **WHEN** the user changes only the bucket
- **THEN** the stored token is unchanged, and the response lists `token` in `secretsSet` without its value

### Requirement: Database connection test
`POST /api/databases/test` SHALL run the driver's connection test on the given settings without storing them. With a `databaseId`, left-out secrets SHALL come from that database. The test SHALL time out after 15 s.

#### Scenario: Stored token used
- **WHEN** the user tests a stored database without retyping the token
- **THEN** the test uses the stored token

### Requirement: Each database resumes on its own
Before an import, the service SHALL ask each enabled database for its newest stored record of the installation, trying up to 3 times, 60 s apart. Each database SHALL receive the records from its own last stored day on.

#### Scenario: Database added later
- **GIVEN** the first database holds data up to today
- **WHEN** an empty second database is added
- **THEN** the next import fills the second one with all available files, and sends the first one only today's records

### Requirement: One failing database does not stop the others
When a database fails, the import SHALL go on with the others. The run SHALL be recorded as failed, naming the failed database, and the status SHALL hold the result per database. When no database can be reached, the source SHALL NOT be contacted.

#### Scenario: Second database down
- **WHEN** one of two databases rejects a write
- **THEN** the other one holds all points, and the status shows an error that names the failed database

#### Scenario: No database configured
- **WHEN** an import is due and no database is enabled
- **THEN** the import fails with "No database is configured" and no source is contacted

### Requirement: Interrupted imports leave no gaps
Points SHALL be written so that a failed import can resume without gaps: history day files first, then minute records in time order, flushed at least every 50 files.

#### Scenario: Backfill fails half way
- **WHEN** the first import fails after some minute files were written
- **THEN** the daily yields from before that point are already stored, and the next import continues with the last stored day
