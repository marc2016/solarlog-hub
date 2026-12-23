# influxdb-export Specification

## Purpose

What is written to InfluxDB 2 and how, so that data stays compatible with solarlog-exporter.

## Requirements

### Requirement: InfluxDB 2 settings
The `influxdb2` driver SHALL have the settings URL (including the scheme), organisation, bucket and token. The token SHALL be a secret.

#### Scenario: URL without scheme
- **WHEN** the user saves URL `influxdb:8086`
- **THEN** the request is rejected with `400` naming the field `settings.url`

### Requirement: Last stored record per installation
Before each import of an installation, the service SHALL take as the last stored record the newest point in measurement `solarlog_min` whose tag `system` equals the installation's name. When there is none, it SHALL use 2000-01-01 00:00 in `TIMEZONE`.

#### Scenario: Previous data present
- **GIVEN** the newest `solarlog_min` point for system `PV-Anlage` is at 2021-03-01T13:00:00Z
- **WHEN** an import of installation `PV-Anlage` starts
- **THEN** 2021-03-01T13:00:00Z is used as the last stored record

#### Scenario: Empty bucket
- **WHEN** the bucket holds no `solarlog_min` points for the installation
- **THEN** 2000-01-01 is used and all available files are imported

#### Scenario: Other installations ignored
- **GIVEN** the bucket also holds newer points for system `Scheune`
- **WHEN** an import of installation `Dach` starts
- **THEN** only `Dach` points are considered

### Requirement: Minute measurement
Each minute datapoint SHALL be written to measurement `solarlog_min` with tags `inverter`, `system` (the installation's name) and `group`, float fields `Pac` and `Eday`, and integer field `temperature`.

#### Scenario: Minute point
- **WHEN** inverter `WR 01` in group `Süd` has a minute datapoint at 2021-03-01 23:55 Europe/Berlin with Pac 10, Eday 50214 and temperature 21
- **THEN** the point `solarlog_min,group=Süd,inverter=WR 01,system=<name> Pac=10,Eday=50214,temperature=21i` is written with time 2021-03-01T22:55:00Z

### Requirement: String measurement
Each string datapoint SHALL be written to measurement `solarlog_min_strings` with tags `inverter`, `system`, `group` and `string`, and float fields `Pdc` and `Udc`.

#### Scenario: String point
- **WHEN** inverter `WR 01` has a `String 1` datapoint with Pdc 20 and Udc 30
- **THEN** a `solarlog_min_strings` point is written with `string=String 1`, `Pdc=20` and `Udc=30`

### Requirement: Day measurement
Each day datapoint SHALL be written to measurement `solarlog_day` with tags `inverter`, `system` and `group`, float fields `Eday` and `PacMax`, and a time of local midnight in `TIMEZONE`.

#### Scenario: Day point across DST
- **WHEN** inverter `WR 01` has a day datapoint for 2023-07-21 with Eday 32203
- **THEN** a `solarlog_day` point is written with time 2023-07-20T22:00:00Z and `Eday=32203`

### Requirement: Writes are idempotent
Writing the same datapoints again SHALL NOT create duplicate series points, because the measurement, tags and timestamp are identical. Re-importing the last stored day on every cycle is therefore safe.

#### Scenario: Two cycles over the same file
- **WHEN** two consecutive imports both read today's minute file
- **THEN** InfluxDB holds one point per inverter and timestamp

### Requirement: InfluxDB connection test
The driver's connection test SHALL check, without writing data points, that the URL is reachable and that the bucket exists, is readable and is writable with the token.

#### Scenario: Token without write access
- **WHEN** the token can read but not write the bucket
- **THEN** the result is `error` stating that write access is missing

### Requirement: Request size
A single write request SHALL hold at most 10 000 points.

#### Scenario: Large flush
- **WHEN** 25 000 points are written at once
- **THEN** they are sent in at least 3 requests
