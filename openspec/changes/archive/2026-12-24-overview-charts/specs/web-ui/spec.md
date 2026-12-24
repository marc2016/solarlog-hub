## ADDED Requirements

### Requirement: Small charts in the overview
For each installation with data in the current month, the overview SHALL show a curve of today's power, summed over the inverters, with its peak, and a bar chart with one bar per day of the current month and the sum of the month. Pointing at or tapping a chart SHALL show the time or day and its value.

#### Scenario: Current data
- **WHEN** `Hausdach` has data of today and of the days before
- **THEN** its entry shows today's curve with the peak, and the bars of the month with the sum

#### Scenario: Read a day
- **WHEN** the user points at the bar of 3 June
- **THEN** the date and the yield of that day are shown

#### Scenario: Nothing recorded today
- **WHEN** the newest data of an installation is from an earlier day of this month
- **THEN** the month chart is shown, and the curve says that there is no data today

### Requirement: Queries for the small charts
The small charts SHALL be reloaded when new data of the installation is stored, and SHALL NOT be reloaded with every refresh of the overview. An installation without data in the current month SHALL show no charts and SHALL NOT cause queries for them.

#### Scenario: Refresh without new data
- **WHEN** the overview refreshes after 30 s and no installation has new data
- **THEN** no chart is loaded again

#### Scenario: Solar-Log stopped uploading
- **WHEN** the newest stored record is 11 months old
- **THEN** the entry shows the time of that record and no charts
