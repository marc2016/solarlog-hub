## ADDED Requirements

### Requirement: Several roofs
Instead of one tilt and azimuth, the plant facts SHALL accept 2 to 10 roofs, each with its own power in kWp, tilt and azimuth. All three SHALL be required for every roof, and the location as well. The installed power SHALL then be the sum of the roofs. A list with a single roof SHALL be stored as power, tilt and azimuth of the plant.

#### Scenario: East-west roof
- **WHEN** the user saves a roof of 5 kWp facing east and one of 4 kWp facing west
- **THEN** both are stored and the installed power is 9 kWp

#### Scenario: Incomplete roof
- **WHEN** the second roof has no tilt
- **THEN** the request is rejected with `400` and names the tilt of the second roof

#### Scenario: Older configuration
- **WHEN** a `config.json` of version 7 is loaded
- **THEN** it is upgraded to version 8, and all installations keep their power, tilt and azimuth
