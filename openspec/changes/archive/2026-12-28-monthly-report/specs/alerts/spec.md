## ADDED Requirements

### Requirement: Ended warnings are kept
The service SHALL keep each warning that has ended, with its start and end, for at least the current and the previous month, also across restarts. The ones of a removed installation SHALL be dropped.

#### Scenario: Repaired inverter
- **WHEN** a warning ended two weeks ago and its end was delivered
- **THEN** the monthly report can still name it
