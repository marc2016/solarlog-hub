## ADDED Requirements

### Requirement: Data coverage
`GET /api/installations/:id/coverage` SHALL return the time of the first and last minute record, the first day with a daily yield, and the first day with any data. Without stored data these SHALL be `null`.

#### Scenario: Older years with daily yields only
- **WHEN** daily yields start in 2012 and minute records in 2015
- **THEN** the first day with data is in 2012 and the first record in 2015

### Requirement: Gaps in the stored data
The coverage SHALL judge every local day in `TIMEZONE` from the first stored one to yesterday as recorded (at least one minute record), yield only (a daily yield but no minute record) or missing (neither). It SHALL return the number of these days in total and per month, and consecutive missing or yield-only days as ranges, newest first.

#### Scenario: Missing days
- **WHEN** `Dach` has records on 1 and 5 May, nothing in between, and it is 6 May
- **THEN** the answer has one missing range from 2 to 4 May with 3 days, and 2 of 5 days are recorded

#### Scenario: Night
- **WHEN** records exist every day from 08:00 to 17:00
- **THEN** nothing is missing or interrupted

#### Scenario: Days before the first minute record
- **WHEN** daily yields start in 2012 and minute records in 2015
- **THEN** the days in between are a yield-only range and not missing

#### Scenario: Data stopped
- **WHEN** the last record is three days old
- **THEN** the days after it up to yesterday are missing

### Requirement: Interruptions during the day
The coverage SHALL list the times within a day, between its first and last record, in which at least two full clock hours in a row have no record of any inverter. It SHALL count the days with such an interruption.

#### Scenario: Outage at noon
- **WHEN** records of a day end at 10:55 and go on at 14:00
- **THEN** the interruption from 11:00 to 14:00 is listed

#### Scenario: Short outage
- **WHEN** records are missing from 10:55 to 12:30
- **THEN** no interruption is listed
