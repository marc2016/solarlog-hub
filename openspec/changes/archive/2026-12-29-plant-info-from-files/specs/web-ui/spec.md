## ADDED Requirements

### Requirement: Facts from the Solar-Log on the installation page
The installation page SHALL show the facts that the import found about the plant, and the inverters with their module power and strings. Estimates SHALL be marked. Without any facts, the section SHALL be missing.

#### Scenario: Estimated number of modules
- **WHEN** the number of modules is an estimate of 546
- **THEN** the page shows "etwa 546" and says how it was calculated

### Requirement: Take over facts from the Solar-Log
Users with `write` SHALL be offered to take over the installed power and the commissioning date, as far as these are not entered yet. Entered values SHALL stay as they are.

#### Scenario: Power missing
- **WHEN** no power is entered, the Solar-Log names 75.15 kWp and the user clicks "Übernehmen"
- **THEN** 75.15 kWp are stored for the plant, the other plant facts stay, and the button disappears

#### Scenario: Everything entered
- **WHEN** power and commissioning date are entered
- **THEN** there is no button
