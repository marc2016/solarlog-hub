## ADDED Requirements

### Requirement: Site of a plant
The optional plant facts SHALL include latitude, longitude, tilt (0–90 degrees) and azimuth (0 = south, -90 = east, 90 = west). They SHALL only be accepted together and with the installed power.

#### Scenario: Incomplete site
- **WHEN** the user enters only the latitude
- **THEN** the request is rejected with `400` and names each missing field
