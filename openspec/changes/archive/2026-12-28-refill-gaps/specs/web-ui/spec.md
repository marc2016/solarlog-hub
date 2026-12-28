## ADDED Requirements

### Requirement: Button to refill gaps
The stored data of an installation SHALL offer users with `write` the button "Lücken nachladen" when there are gaps or interruptions. It SHALL be disabled while an import or a refill is running. After a refill, the section SHALL show on how many days with gaps data was added, how many files could not be read, or why it failed, and SHALL reload the stored data.

#### Scenario: Part of the days is found
- **WHEN** a refill added data on 1 of 3 days
- **THEN** the section shows "An 1 von 3 Tagen mit Lücken wurden Daten ergänzt" and the list of gaps is reloaded

#### Scenario: Reader
- **WHEN** a user with `read` opens the page
- **THEN** there is no button

#### Scenario: No gaps
- **WHEN** nothing is missing
- **THEN** there is no button
