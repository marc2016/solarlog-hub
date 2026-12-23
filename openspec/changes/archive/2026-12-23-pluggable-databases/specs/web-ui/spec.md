## ADDED Requirements

### Requirement: Database page
The UI SHALL list the configured databases and let the user add, edit, enable/disable, test and delete them. The form SHALL be built from the driver's field description, with the same validation display and secret handling as the installation form. It SHALL mark the database that live values are read from.

#### Scenario: Change bucket
- **WHEN** the user changes the bucket and saves
- **THEN** a confirmation is shown, and the next imports write to the new bucket

#### Scenario: Delete a database
- **WHEN** the user deletes a database
- **THEN** a confirmation names it and says that its data stays

### Requirement: Result per database
When more than one database took part in an import, the installation page SHALL show the result for each of them.

#### Scenario: One database failed
- **WHEN** the last import failed for one of two databases
- **THEN** the page shows the error next to that database and the points written to the other one
