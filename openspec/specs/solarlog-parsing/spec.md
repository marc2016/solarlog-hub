# solarlog-parsing Specification

## Purpose

How the files of a Solar-Log are parsed and turned into measurements.

## Requirements

### Requirement: Inverters from base_vars.js
The service SHALL build one inverter per `WRInfo[i]` entry in `base_vars.js`, in index order, taking the type from element 0, the power from element 2 and the name from element 4. Parsing SHALL NOT execute the file's code.

#### Scenario: Two inverters configured
- **WHEN** `base_vars.js` contains `WRInfo[0]=new Array("PAC7","100001",7800,1,"WR 1",...)` and `WRInfo[1]=new Array("PAC7","100002",7800,1,"WR 2",...)`
- **THEN** two inverters are known, at index 0 and 1, with type `PAC7` and power 7800

#### Scenario: No inverters
- **WHEN** `base_vars.js` contains no `WRInfo` entries
- **THEN** the import fails with the error "No inverter in config found" and writes nothing

### Requirement: Inverter name normalisation
Inverter names matching `WR <number>` SHALL have the number left-padded with zeros to two digits.

#### Scenario: Single-digit name
- **WHEN** an inverter is named `WR 1`
- **THEN** its name is `WR 01`

#### Scenario: Other names untouched
- **WHEN** inverters are named `WR 12` and `Garage`
- **THEN** their names stay `WR 12` and `Garage`

### Requirement: Inverter groups
An inverter SHALL belong to group `AnlagenGrp[g][0]` when its 1-based number is listed in `AnlagenGrp[g][1]`. Otherwise its group SHALL be `nogroup`.

#### Scenario: Inverter in a group
- **WHEN** `AnlagenGrp[0]=new Array("Süd",...)` and `AnlagenGrp[0][1][0]=1`
- **THEN** the inverter at index 0 has group `Süd`

#### Scenario: Inverter without group
- **WHEN** no `AnlagenGrp` entry lists inverter number 2
- **THEN** the inverter at index 1 has group `nogroup`

### Requirement: DC strings per inverter
Each inverter SHALL have the DC string names given by `WRInfo[i][6]`. When that entry is absent, it SHALL have one string named `String 1`.

#### Scenario: Default string
- **WHEN** `WRInfo[0][6]` is not set
- **THEN** inverter 0 has exactly one string, `String 1`

#### Scenario: Named strings
- **WHEN** `WRInfo[0][6]=new Array("Ost","West")`
- **THEN** inverter 0 has the strings `Ost` and `West`, in that order

### Requirement: Minute records
Each line starting with `m[mi++]="` SHALL be read as one timestamp `DD.MM.YY HH:MM:SS` in `TIMEZONE`, followed by one `|`-separated segment per inverter. For an inverter with n strings, a segment of `;`-separated values SHALL be laid out as Pac; Pdc×n; Eday; Udc×n; and an optional temperature. Each segment SHALL yield one minute datapoint (Pac, Eday, temperature) and one string datapoint per string (Pdc, Udc).

#### Scenario: One string with temperature
- **GIVEN** inverter 0 has one string
- **WHEN** the line is `m[mi++]="01.03.21 23:55:00|10;20;50214;30;21"`
- **THEN** inverter 0 gets a minute datapoint at 2021-03-01 23:55 Europe/Berlin with Pac 10, Eday 50214 and temperature 21, and a `String 1` datapoint with Pdc 20 and Udc 30

#### Scenario: Without temperature
- **WHEN** a one-string segment is `0;0;23197;0`
- **THEN** the minute datapoint has temperature 0

#### Scenario: Two strings
- **GIVEN** inverter 0 has strings `Ost` and `West`
- **WHEN** its segment is `500;240;260;9000;610;620;35`
- **THEN** Pac is 500, Eday 9000 and temperature 35, `Ost` has Pdc 240 and Udc 610, and `West` has Pdc 260 and Udc 620

### Requirement: Day records
Each line starting with `da[dx++]="` SHALL be read as a date `DD.MM.YY` at midnight in `TIMEZONE`, followed by one `|`-separated segment per inverter with the values Eday; PacMax. Each segment SHALL yield one day datapoint.

#### Scenario: Day line
- **WHEN** the line is `da[dx++]="01.03.21|35487;0|35217;0"`
- **THEN** inverter 0 gets a day datapoint for 2021-03-01 with Eday 35487 and PacMax 0, and inverter 1 gets Eday 35217

### Requirement: Value conversion
Empty values SHALL be read as 0. Pac, Eday, Pdc, Udc and PacMax SHALL be floating-point numbers. Temperature SHALL be an integer.

#### Scenario: Empty value
- **WHEN** a minute segment is `;5;100;300;`
- **THEN** Pac is 0.0 and temperature is 0

### Requirement: Malformed records skipped
The service SHALL skip lines that start with neither record prefix. It SHALL skip a record line that has more inverter segments than configured inverters. It SHALL skip a single segment whose value count does not fit the inverter's string count, or a day segment with fewer than two values. Skipping SHALL NOT abort the import.

#### Scenario: Too many segments
- **GIVEN** two inverters are configured
- **WHEN** a minute line has three inverter segments
- **THEN** the whole line is skipped

#### Scenario: Segment with wrong length
- **GIVEN** inverter 0 has one string
- **WHEN** its segment has 6 values
- **THEN** that segment yields no datapoints and the other segments on the line are still read

### Requirement: Records before the last stored day dropped
Datapoints whose calendar date is before the calendar date of the last stored record SHALL be dropped. Datapoints on that date or later SHALL be kept.

#### Scenario: Older record
- **GIVEN** the last stored record is on 2021-03-01
- **WHEN** a minute line has the timestamp `28.02.21 23:55:00`
- **THEN** no datapoint is produced for it

### Requirement: Duplicate timestamps collapse
Within one import, an inverter SHALL keep at most one minute datapoint per timestamp, one string datapoint per string and timestamp, and one day datapoint per date. The record read last SHALL win.

#### Scenario: Day seen in two files
- **WHEN** `days.js` and `days_hist.js` both contain 01.03.21 for inverter 0
- **THEN** only one day datapoint for 2021-03-01 is written for inverter 0

### Requirement: Facts about the plant from base_vars.js
The service SHALL read these facts from `base_vars.js`, each only when it is there: installed power (`AnlagenKWP` in W, otherwise the number in `HPLeistung`), module text (`HPModul`), inverter text (`HPWR`), orientation (`HPAusricht`), commissioning (`HPInbetrieb`), site (`HPStandort`), model and firmware of the Solar-Log, and per inverter its name, type, module power and named strings. Missing or unreadable facts SHALL NOT make an import fail.

#### Scenario: Complete description
- **WHEN** the file has `AnlagenKWP=75150`, `HPLeistung="75,15 kWp"` and `HPInbetrieb="29.06.2010"`
- **THEN** the installed power is 75.15 kWp and the commissioning date is 2010-06-29

#### Scenario: Empty description
- **WHEN** all `HP…` texts are empty
- **THEN** only the installed power and the inverters are known

### Requirement: Number of modules
The number of modules and their power SHALL be taken from the module text when it names them. A number that does not fit the installed power SHALL be ignored. A missing number SHALL be estimated from the installed power and the power per module, and marked as an estimate. When the text names several different values, the service SHALL derive nothing.

#### Scenario: Number in the text
- **WHEN** the text is `ABC 2100, 225Wp_334 Module` and the power is 75.15 kWp
- **THEN** there are 334 modules of 225 W, not marked as an estimate

#### Scenario: Only the type
- **WHEN** the text is `OKTOLON 190M36V1` and the power is 103.76 kWp
- **THEN** there are 546 modules of 190 W, marked as an estimate

#### Scenario: Two module types
- **WHEN** the text is `100 x 225 Wp, 50 x 230 Wp`
- **THEN** neither a number of modules nor a power per module is given
