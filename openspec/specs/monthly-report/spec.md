# monthly-report Specification

## Purpose

The e-mail at the start of each month that sums up the own plants: when it is sent and what it says.

## Requirements

### Requirement: Own switch
The e-mail settings SHALL have a flag `monthlyReport`, off by default, next to the flag for warnings. The report SHALL use the mail server and the recipients of the warnings. The settings SHALL be complete when either flag is on.

#### Scenario: Only the report
- **WHEN** warnings by e-mail are off and the monthly report is on
- **THEN** the report is sent and warnings are not sent by e-mail

#### Scenario: Update from an older version
- **WHEN** e-mail was set up before the report existed
- **THEN** warnings are sent as before and no report is sent

### Requirement: Monthly delivery
When the report is switched on, the service SHALL send it for the previous month by e-mail on the first day of a month from 8:00 in `TIMEZONE`. A failed attempt SHALL be repeated every hour until the end of the seventh day, and its error SHALL be available from the API. Each month SHALL be sent at most once, also across restarts. Without own installations nothing SHALL be sent.

#### Scenario: Start of the month
- **WHEN** it is 8:30 on 1 January
- **THEN** the report for December is sent, and no second one follows

#### Scenario: Hub was off
- **WHEN** the hub starts on 3 January and the report for December was not sent
- **THEN** it is sent

#### Scenario: Middle of the month
- **WHEN** the report is switched on on 15 January
- **THEN** the first one is sent on 1 February

#### Scenario: Database down
- **WHEN** the database does not answer
- **THEN** nothing is sent until a later attempt succeeds

### Requirement: Content of the report
The report SHALL contain for every own installation the yield of the month, the comparison with the same month of the year before, the revenue when a feed-in tariff is known, and the problems. With several installations it SHALL contain their sums. Observed installations SHALL be left out.

#### Scenario: Two plants
- **WHEN** `Dach` and `Scheune` are own plants and `Nachbar` is an observed one
- **THEN** the report shows `Dach`, `Scheune` and their sum

#### Scenario: No tariff
- **WHEN** no feed-in tariff is entered for a plant
- **THEN** the report shows no revenue for it

### Requirement: Fair comparison
The change against the year before SHALL be computed from the days with a yield in both years. When days were left out, the report SHALL name the number of days compared.

#### Scenario: Gap last year
- **WHEN** ten days of the month are missing in the year before
- **THEN** the change is computed from the other days and the report says so

#### Scenario: First year
- **WHEN** there are no yields from the year before
- **THEN** the report shows no change

### Requirement: Problems in the report
The report SHALL list the warnings that were active during the month with their periods, and the number of days without a yield since the first stored one. When warnings are switched off for a plant, or were not yet recorded during the whole month, it SHALL say so.

#### Scenario: Inverter failed twice
- **WHEN** `WR 1` failed from 3 to 5 December and again on 20 December
- **THEN** the report lists the problem once with both periods

### Requirement: Send the last report on request
`POST /api/notifications/report` SHALL send the report for the previous month with the given e-mail settings without storing them. Left-out secrets SHALL be the stored ones. The monthly delivery SHALL NOT be affected.

#### Scenario: Try it out
- **WHEN** the user requests the report on 15 January
- **THEN** the report for December is sent to the recipients in the form
