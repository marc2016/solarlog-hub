## ADDED Requirements

### Requirement: Warnings page
The UI SHALL have a page with the current warnings and the settings of e-mail and Pushover. Each channel SHALL have a button that sends a test message with the values in the form. A failed delivery SHALL be shown there.

#### Scenario: Test before saving
- **WHEN** the user enters a token and a user key and sends a test message
- **THEN** the result is shown and nothing is stored

### Requirement: Warnings next to the plants
The overview and the installation page SHALL show the current warnings. Without warnings, nothing SHALL be shown there.

#### Scenario: Failed inverter
- **WHEN** a warning for `WR 1` of `Dach` is active
- **THEN** the overview and the page of `Dach` show it
