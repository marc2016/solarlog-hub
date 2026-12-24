## ADDED Requirements

### Requirement: Stored data of an installation
The installation page SHALL show the first and last record, the share of days with data and the number of missing days. It SHALL show every month since the first stored day in a grid of years and months that tells complete months, months with gaps, months with daily yields only and empty months apart, not by colour alone. It SHALL list the gaps with their dates.

#### Scenario: Gap in May
- **WHEN** 2 to 4 May 2024 are missing
- **THEN** the grid marks May 2024 with 3 affected days, and the list shows the range

#### Scenario: Complete data
- **WHEN** nothing is missing
- **THEN** the section says that there are no gaps

### Requirement: Stored data of all installations
The UI SHALL have a page, linked from the overview, that lists for every installation since when and until when data is stored, the share of days with data and the missing days. A failed query SHALL be shown in the row of its installation and SHALL NOT hide the others.

#### Scenario: Eleven plants
- **WHEN** the user opens the page
- **THEN** the plants are queried one after the other and each row fills as soon as its answer is there
