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
