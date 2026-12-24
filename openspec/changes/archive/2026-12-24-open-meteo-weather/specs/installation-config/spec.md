## MODIFIED Requirements

### Requirement: Site of a plant
The optional plant facts SHALL include latitude, longitude, tilt (0–90 degrees) and azimuth (0 = south, -90 = east, 90 = west). Latitude and longitude SHALL only be accepted together. Tilt and azimuth SHALL only be accepted together, with the location and with the installed power.

#### Scenario: Incomplete site
- **WHEN** the user enters only the latitude
- **THEN** the request is rejected with `400` and names the longitude

#### Scenario: Location only
- **WHEN** the user enters latitude and longitude and nothing else
- **THEN** the installation is stored and the hub fetches its weather

#### Scenario: Incomplete angles
- **WHEN** the user enters only the tilt
- **THEN** the request is rejected with `400` and names each missing field

## ADDED Requirements

### Requirement: Names of the stored weather
An installation SHALL have two optional settings for the stored weather: the measurement and the value of the tag `system`. A save request without them SHALL keep the stored ones, and empty values SHALL mean the defaults.

#### Scenario: Older configuration
- **WHEN** a `config.json` of version 6 is loaded
- **THEN** it is upgraded to version 7, and all installations keep their settings
