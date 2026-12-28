## MODIFIED Requirements

### Requirement: Warnings page
The UI SHALL have a page with the current warnings and the settings of e-mail and Pushover. Each channel SHALL have a button that sends a test message with the values in the form. The monthly report SHALL have its own switch below e-mail and a button that sends the last report with the values in the form. A failed delivery SHALL be shown there.

#### Scenario: Test before saving
- **WHEN** the user enters a token and a user key and sends a test message
- **THEN** the result is shown and nothing is stored

#### Scenario: Only the report
- **WHEN** the user switches on only the monthly report
- **THEN** the fields for the mail server and the recipients appear
