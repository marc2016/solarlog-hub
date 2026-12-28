## ADDED Requirements

### Requirement: Sums in the overview
With at least two own installations, the overview SHALL show above them the sum of their current power, and of their yield for today, the current month and the current year. Below each yield it SHALL show the revenue when at least one installation has a feed-in tariff, and SHALL say how many installations it covers when these are not all. It SHALL name installations without values of today and those that could not be read.

#### Scenario: Sum of all plants
- **WHEN** two own plants deliver 3 kW and 2 kW
- **THEN** the overview shows 5,00 kW above their cards

#### Scenario: One plant
- **WHEN** there is one own plant
- **THEN** no sums are shown and none are queried

#### Scenario: Night
- **WHEN** no plant has values of today yet
- **THEN** the overview says so instead of naming every plant, and shows no power

### Requirement: Queries for the sums
The sums SHALL be reloaded when new data of an own installation is stored, and SHALL NOT be reloaded with every refresh of the overview.

#### Scenario: Refresh without new data
- **WHEN** the overview refreshes after 30 s and no installation has new data
- **THEN** the sums are not loaded again
