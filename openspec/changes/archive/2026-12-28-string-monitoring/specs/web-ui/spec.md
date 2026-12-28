## ADDED Requirements

### Requirement: Strings on the installation page
The installation page SHALL show the DC power and the voltage per string of a day as two line charts with the same time axis and colours, with a date picker, and as a table. At most eight strings SHALL be shown at once. With more, a selection SHALL offer the others by inverter.

#### Scenario: Compare strings
- **WHEN** the user opens the page of an installation with two inverters with two strings each
- **THEN** both charts show four lines, named by inverter and string

#### Scenario: Many inverters
- **WHEN** the installation has ten inverters with one string each
- **THEN** the charts show the first eight, and the selection leads to the other two

#### Scenario: Nothing stored
- **WHEN** no string values are stored for the selected day
- **THEN** a text says so instead of empty charts
