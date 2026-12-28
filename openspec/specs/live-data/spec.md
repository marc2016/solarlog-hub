# live-data Specification

## Purpose

How current values are read from the first enabled database and reach the web interface.

## Requirements

### Requirement: Data comes from the first enabled database
Live data SHALL be read from the first enabled database in the configured order, filtered by the installation's `system` name. It SHALL NOT contact the Solar-Log. Values SHALL therefore be at most as fresh as the last import.

#### Scenario: Freshness shown
- **WHEN** the newest stored minute point of `Dach` is from 12:05 and it is now 12:12
- **THEN** the current-values response has `dataTime` 12:05 (UTC), so the UI can show the age of the data

#### Scenario: Database unreachable
- **WHEN** that database cannot be reached
- **THEN** live-data requests return `502` with the error message, and imports are not affected

#### Scenario: No database
- **WHEN** no enabled database is configured
- **THEN** live-data requests return `502` saying that no database is set up

### Requirement: Current values
`GET /api/installations/:id/live` SHALL return, for every inverter of the installation, the newest `solarlog_min` values from the last 24 hours: `Pac`, `Eday` and `temperature`, with their time and the inverter's `group`. It SHALL also return the sum of `Pac` and the sum of `Eday` over those inverters, and the newest time among them as `dataTime`. With no data in the last 24 hours, the inverter list SHALL be empty and `dataTime` SHALL be `null`.

#### Scenario: Two inverters
- **WHEN** `WR 01` last reported Pac 3000/Eday 12000 and `WR 02` last reported Pac 2500/Eday 11000
- **THEN** the response lists both inverters with their values, plus `totalPac` 5500 and `totalEday` 12000 + 11000 = 23000

#### Scenario: At night with no recent data
- **WHEN** the installation has no `solarlog_min` points in the last 24 hours
- **THEN** the response has an empty inverter list and `dataTime: null`

### Requirement: Power curve
`GET /api/installations/:id/power?date=YYYY-MM-DD` SHALL return the `Pac` series per inverter for that local day in `TIMEZONE`, aggregated as the mean over 10-minute windows. Without `date`, it SHALL return today's series. An invalid date SHALL return `400`.

#### Scenario: Today's curve
- **WHEN** the UI requests the power curve without a date
- **THEN** it receives, per inverter, a list of `[time, meanPac]` pairs covering 00:00–24:00 of the current day in `TIMEZONE`

#### Scenario: Invalid date
- **WHEN** the UI requests `date=2024-13-40`
- **THEN** the response is `400`

### Requirement: Daily yield
`GET /api/installations/:id/yield?days=N` SHALL return the `Eday` value from `solarlog_day` per local day for the last N days (1–366, default 30), both summed over all inverters and per inverter.

#### Scenario: Last 30 days
- **WHEN** the UI requests the daily yield without `days`
- **THEN** it receives up to 30 entries of `[date, totalEday]`, oldest first, plus the same series per inverter

### Requirement: Unknown installation
Live-data routes SHALL return `404` for an unknown installation id, and SHALL require a session as defined in `admin-auth`.

#### Scenario: Unknown id
- **WHEN** the UI requests `/api/installations/does-not-exist/live`
- **THEN** the response is `404`

### Requirement: Revenue
`GET /api/installations/:id/revenue` SHALL return the revenue in euros for today, the current month, the current year and all stored days, computed from the daily yields of all inverters. The self-consumed share SHALL count with the electricity price and the rest with the feed-in tariff. Without a tariff, the revenue SHALL be `null` and no database SHALL be queried.

#### Scenario: Full feed-in
- **WHEN** the tariff is 10 ct and today's yield is 30 kWh
- **THEN** today's revenue is 3.00 euros

#### Scenario: Yields start late
- **WHEN** the plant was commissioned more than 31 days before the first stored daily yield
- **THEN** the answer marks the total as incomplete

### Requirement: Payback
With a purchase cost, the answer SHALL include the share already earned. Once the stored yields cover at least 365 days, it SHALL include the expected payback date, extrapolated from the average so far.

#### Scenario: Forecast after a year
- **WHEN** the yields of exactly one year earned half of the cost
- **THEN** the share is 50 % and the expected payback date is one year from today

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

### Requirement: Time of the last stored record
`GET /api/installations/:id/live` SHALL also return the time of the installation's newest stored `solarlog_min` point as `lastRecordAt`, however old it is, or `null` when nothing is stored.

#### Scenario: Solar-Log stopped uploading
- **WHEN** the newest `solarlog_min` point of the installation is 11 months old
- **THEN** the response has `dataTime: null` and that point's time as `lastRecordAt`

#### Scenario: Nothing stored
- **WHEN** the installation has no `solarlog_min` points at all
- **THEN** `dataTime` and `lastRecordAt` are both `null`

### Requirement: Yields per month and year
`GET /api/installations/:id/history` SHALL return the sum of all stored daily yields over all inverters for every month and every year with data, oldest first. Each entry SHALL have the number of days with a daily yield and the number of calendar days, and a state:
- `running` for the current month and year in `TIMEZONE`
- `partial` for a past month with a missing day, and for a past year with more than three missing days
- `complete` otherwise

#### Scenario: Plant stops in January
- **WHEN** the last daily yield is from 23 January 2026 and it is December 2026
- **THEN** January 2026 is `partial` with 23 of 31 days, and there is no entry for February 2026

#### Scenario: Current month
- **WHEN** it is 24 December and every day of December so far has a yield
- **THEN** December and the year are `running`

#### Scenario: One lost day
- **WHEN** 5 May 2024 is the only day of 2024 without a yield
- **THEN** May 2024 is `partial` and 2024 is `complete` with 365 of 366 days

### Requirement: Curves per string
`GET /api/installations/:id/strings?date=YYYY-MM-DD` SHALL return DC power (`Pdc`) and voltage (`Udc`) from `solarlog_min_strings` per inverter and string for that local day in `TIMEZONE`, aggregated as means over 10-minute windows. Without `date`, it SHALL return today's series. An invalid date SHALL return `400`.

#### Scenario: Inverter with two strings
- **WHEN** `WR 01` has the strings `String 1` and `String 2` with data on the requested day
- **THEN** the answer has one series for each, with `[time, power, voltage]` entries, oldest first

#### Scenario: Invalid date
- **WHEN** the UI requests `date=2024-13-40`
- **THEN** the response is `400`

### Requirement: Sums of all own installations
`GET /api/totals` SHALL return the sum over all installations that are not observed: the current power, and the yield of today, the current month and the current year in `TIMEZONE`. Current values from an earlier day SHALL NOT count. The yield of today SHALL be the larger one of the current values and the stored daily yield, and SHALL be part of the month and the year. The answer SHALL name the installations without values of today.

#### Scenario: Two own plants and an observed one
- **WHEN** `Dach` delivers 3000 W, `Scheune` 2000 W and the observed `Nachbar` 1000 W
- **THEN** the power is 5000 W

#### Scenario: Values of yesterday
- **WHEN** the newest values of `Scheune` are from yesterday evening
- **THEN** they count neither as power nor as yield of today, its stored daily yields count for the month and the year, and the answer names `Scheune`

#### Scenario: Daily yield not stored yet
- **WHEN** the current values of today show 12 kWh and no daily yield is stored for today
- **THEN** today, the month and the year include these 12 kWh

### Requirement: Revenue of all own installations
The sums SHALL include the revenue of today, the current month and the current year of the own installations with a feed-in tariff, the number of these installations, and whether it rests on an assumed self-consumption. Without any tariff, the revenue SHALL be `null`.

#### Scenario: Only some have a tariff
- **WHEN** one of two plants has a tariff of 10 ct and yielded 30 kWh today
- **THEN** today's revenue is 3.00 euros from one installation

### Requirement: Failed installations in the sums
When the values of some installations cannot be read, the sums SHALL cover the others and the answer SHALL name the failed ones. When none can be read, the response SHALL be `502` with the error message.

#### Scenario: One plant fails
- **WHEN** the query for `Scheune` fails and the one for `Dach` succeeds
- **THEN** the answer has the values of `Dach` and names `Scheune` as failed
