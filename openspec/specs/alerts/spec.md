# alerts Specification

## Purpose

When the hub warns about a plant, and how these warnings reach the user.

## Requirements

### Requirement: Hourly check
The service SHALL check every installation with warnings switched on once an hour. A rule that cannot be judged, because data is missing or a service or database does not answer, SHALL neither start nor end a warning. A failing check or delivery SHALL NOT affect imports.

#### Scenario: Weather service down
- **WHEN** Open-Meteo does not answer
- **THEN** no yield warning starts, and an existing one stays

### Requirement: Yield too low
For an installation with a site, the service SHALL warn when the yield was below the threshold on each of the last three days that can be judged. Only complete days of the last 14 with an expected yield of at least 0.5 kWh/kWp SHALL be judged. The warning SHALL end when the newest of them reaches the threshold.

#### Scenario: Three bad days
- **WHEN** a plant with a threshold of 60 % reached 40 % of the expected yield on three days in a row
- **THEN** a warning starts that names the share and the threshold

#### Scenario: Two bad days
- **WHEN** only the last two days were below the threshold
- **THEN** no warning starts

### Requirement: Worse than the other plants
When at least two other installations with a known power have data for a day, the service SHALL judge the yield per kWp against their mean in the same way and with the same threshold.

#### Scenario: Only one other plant
- **WHEN** only one other installation has a known power
- **THEN** this rule is not applied

### Requirement: Inverter without output
The service SHALL warn for each inverter without any output during the newest two hours of today's data while the other inverters of the installation delivered at least 100 W on average all that time. Inverters without a yield in the last 30 days SHALL NOT start a warning. The warning SHALL end when the inverter delivers again.

#### Scenario: One of two inverters fails
- **WHEN** `WR 1` delivers nothing for two hours at noon and `WR 2` delivers 3 kW
- **THEN** a warning for `WR 1` starts

#### Scenario: Night
- **WHEN** no inverter delivers anything
- **THEN** no warning starts, and an existing one stays

### Requirement: No new data
For an installation with automatic imports, the service SHALL warn when there was no successful import or no new record for 24 hours plus the poll interval. After a start of the service, this SHALL only be judged once an import has finished.

#### Scenario: FTP access broken
- **WHEN** all imports of an installation have failed for more than a day
- **THEN** a warning starts that names the time of the last data

#### Scenario: Hub was switched off
- **WHEN** the hub starts after three days and the first import succeeds
- **THEN** no warning starts

### Requirement: One message per problem
Each warning SHALL lead to one message per enabled channel when it starts and one when it ends, also across restarts. Everything new in one check SHALL be sent as one message. A failed delivery SHALL be repeated at the next check on that channel only, and the error SHALL be available from the API. When a warning ends that was never delivered, or when the installation is removed or its warnings are switched off, nothing SHALL be sent.

#### Scenario: Problem lasts
- **WHEN** a problem is found in ten checks in a row, with a restart in between
- **THEN** exactly one message is sent

#### Scenario: Mail server down
- **WHEN** Pushover accepts a message and the mail server does not
- **THEN** the next check sends it by e-mail only

### Requirement: Recipients
`GET/PUT /api/notifications` SHALL read and change the two channels, each with an enabled flag:
- e-mail: server, port, encryption (`starttls`, `tls`, `none`), user, password, sender and one or more recipients
- Pushover: application token and user key

An enabled channel SHALL be complete. The password, the token and the user key SHALL never be returned, only whether they are set. A secret left out SHALL be kept, and an empty value SHALL clear it.

#### Scenario: Several addresses
- **WHEN** the user enters `a@example.org, b@example.org`
- **THEN** both receive the messages

#### Scenario: Secrets stay hidden
- **WHEN** the settings are read
- **THEN** the response has `passwordSet`, `tokenSet` and `userKeySet`, but none of the values

### Requirement: Test message
`POST /api/notifications/test` SHALL send a test message with the given settings of one channel without storing them. Left-out secrets SHALL be the stored ones. The result SHALL be the success or the error of the service, without secrets.

#### Scenario: Wrong token
- **WHEN** Pushover rejects the token
- **THEN** the result is an error with the reason given by Pushover

### Requirement: Current warnings
`GET /api/alerts` SHALL return the warnings that are active, with installation, kind, text and start, also when no channel is set up.

#### Scenario: No recipients
- **WHEN** no channel is set up and an inverter fails
- **THEN** the warning is listed and nothing is sent

### Requirement: Weak string
The service SHALL warn for each string whose DC power was below the threshold of the installation on each of the last three days that can be judged. The measure SHALL be the power to be expected from the other strings on that day. Only complete days of the last 14 SHALL be judged. The warning SHALL end when the newest of them reaches the threshold.

#### Scenario: One string loses half of its power
- **WHEN** `String 2` of `WR 01` delivers 40 % of its usual share on three days in a row and the threshold is 60 %
- **THEN** a warning starts that names the string, the inverter, the share and the threshold

#### Scenario: Repaired
- **WHEN** the newest judged day of a string with a warning reaches the threshold
- **THEN** the warning ends

### Requirement: Expected power of a string
The expected power of a string SHALL follow from the power of the other strings on that day and the usual ratio between them. The usual ratio SHALL come from the 30 days before the last 14. While a warning is active, it SHALL come from the 30 days that end 14 days before its start.

#### Scenario: Different sizes and directions
- **WHEN** a string has always delivered half as much as the others
- **THEN** no warning starts

#### Scenario: Defect lasts for months
- **WHEN** a string has been weak for 60 days
- **THEN** its warning is still active

#### Scenario: Plant extended
- **WHEN** a new inverter with strings of its own is added
- **THEN** neither the old nor the new strings cause a warning

### Requirement: Days that say nothing about a string
A day SHALL NOT be judged and SHALL NOT count as a reference day
- for any string, when the strings together delivered less than 20 % of the best day of the period
- for the strings of an inverter that delivered nothing all day

A string SHALL NOT be judged with fewer than five reference days, when it usually delivered less than 5 % of the average string, or when the installation has no other string to compare it with.

#### Scenario: Dark days
- **WHEN** three days are so dark that all strings deliver hardly anything
- **THEN** no warning for a string starts, and an existing one stays

#### Scenario: Inverter fails
- **WHEN** an inverter with two strings delivers nothing for several days
- **THEN** only the warning for the inverter starts

#### Scenario: Unused input
- **WHEN** an inverter reports a second string that never delivers anything
- **THEN** no warning starts for it

### Requirement: Ended warnings are kept
The service SHALL keep each warning that has ended, with its start and end, for at least the current and the previous month, also across restarts. The ones of a removed installation SHALL be dropped.

#### Scenario: Repaired inverter
- **WHEN** a warning ended two weeks ago and its end was delivered
- **THEN** the monthly report can still name it
