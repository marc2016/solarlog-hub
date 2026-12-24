## MODIFIED Requirements

### Requirement: Restraint with outside services
Without location, tilt and azimuth, the comparison SHALL NOT contact any reference service. The location SHALL be rounded to two decimals before it is sent, and answers SHALL be cached for at least 6 hours.

#### Scenario: No site entered
- **WHEN** the comparison of a plant without tilt and azimuth is opened
- **THEN** the comparison sends no request except to the database
