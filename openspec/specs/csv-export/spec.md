# csv-export Specification

## Purpose

How the stored yields of an installation are downloaded as a table for billing, taxes or a spreadsheet.

## Requirements

### Requirement: Export of yields
`GET /api/installations/:id/export` SHALL return the stored yields of the installation as a CSV file. `period` SHALL be `day`, `month` or `year`; the optional `year` SHALL limit the file to that year. Other values SHALL be answered with `400`. The file name SHALL contain the installation's name, the kind of values and the year if one is given. The route SHALL need a session, and users with `read` SHALL be able to use it.

#### Scenario: Months of a year
- **WHEN** a user calls the route of `Dach` with `period=month&year=2025`
- **THEN** the answer is a file `Dach-Monatswerte-2025.csv` with one row per month of 2025

#### Scenario: Unknown period
- **WHEN** `period` is `week`
- **THEN** the response is `400`

#### Scenario: Without a session
- **WHEN** a client without a cookie calls the route
- **THEN** the response is `401`

### Requirement: Content
Each row SHALL contain the period and the yield in kWh summed over all inverters. With more than one inverter, each SHALL have its own column. Rows for months and years SHALL also contain the number of stored days and of calendar days. Sums SHALL be those of `GET /api/installations/:id/history`.

#### Scenario: Two inverters
- **WHEN** `WR 1` has 5000 Wh and `WR 2` has 3000 Wh on 2024-07-01
- **THEN** the row of that day has 8,000 in total, 5,000 for `WR 1` and 3,000 for `WR 2`

### Requirement: Missing data
The file SHALL have a row for every period from the first to the last one with data, within the chosen year. A period without data SHALL have empty values, not 0.

#### Scenario: Lost day
- **WHEN** yields are stored for 1 and 3 July but not for 2 July
- **THEN** the row of 2 July has an empty yield, and the row of July counts 2 stored days of 31

#### Scenario: Nothing stored
- **WHEN** the installation has no yields
- **THEN** the file contains only the headings

### Requirement: Revenue
When a feed-in tariff is entered, the file SHALL contain the revenue in euros, calculated as in the revenue section. The heading SHALL say that it is estimated when it rests on a share of self-consumption. Without a tariff the column SHALL be missing.

#### Scenario: Tariff
- **WHEN** the tariff is 10 ct/kWh and a month has 250 kWh
- **THEN** its revenue is 25,00

### Requirement: Format
The file SHALL be UTF-8 with a byte order mark, with semicolons between the columns, a decimal comma, no thousands separators, CRLF line ends and German headings. Text that a spreadsheet would take for a formula SHALL be defused.

#### Scenario: Inverter named like a formula
- **WHEN** an inverter is called `=1+1`
- **THEN** its heading does not start with `=`
