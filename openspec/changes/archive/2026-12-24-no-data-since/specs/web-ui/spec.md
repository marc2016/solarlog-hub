## MODIFIED Requirements

### Requirement: Stored data of all installations
The UI SHALL have a page, linked from the overview, that lists for every installation since when and until when data is stored, the share of days with data and the missing days. For an installation whose last record is at least 24 hours old, it SHALL show for how many full days there has been no data. A failed query SHALL be shown in the row of its installation and SHALL NOT hide the others.

#### Scenario: Eleven plants
- **WHEN** the user opens the page
- **THEN** the plants are queried one after the other and each row fills as soon as its answer is there

#### Scenario: Plant that stopped
- **WHEN** the last record of `Dach` is 10 days and 3 hours old and the one of `Scheune` 14 hours
- **THEN** the column "Keine Daten seit" shows "10 Tagen" for `Dach` and "–" for `Scheune`
