## ADDED Requirements

### Requirement: Download of yields
The installation page SHALL offer users of every role to download the yields as CSV, with a choice of daily, monthly or yearly values and of all years or one with data. Without stored yields it SHALL say so instead. A failed download SHALL show the error and SHALL save no file.

#### Scenario: Daily values of a year
- **WHEN** the user chooses "Tageswerte" and "2025" and clicks "CSV herunterladen"
- **THEN** the browser saves the file with the daily values of 2025

#### Scenario: Database not reachable
- **WHEN** the query fails
- **THEN** the page shows the message and no file is saved
