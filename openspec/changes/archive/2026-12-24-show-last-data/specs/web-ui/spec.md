## MODIFIED Requirements

### Requirement: Overview page
The overview SHALL list all installations. For each one it SHALL show:
- the name and whether it is enabled
- the current total power and today's yield from `live-data`, with the age of the data
- without values from the last 24 hours, the time and age of the last stored data instead, or that nothing is stored yet
- the result and time of the last import, any error message, and the next planned import

The page SHALL refresh this data at least every 30 s while it is open.

#### Scenario: Failed import visible
- **WHEN** the last import of `Scheune` failed
- **THEN** its entry is highlighted as failed and shows the error message and time

#### Scenario: Solar-Log stopped uploading
- **WHEN** imports succeed but the newest stored record is from 2026-01-23 08:20
- **THEN** the entry shows "Letzte Daten vom 23.01.2026, 08:20" with its age
