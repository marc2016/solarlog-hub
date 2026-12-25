# weather Specification

## Purpose

How the weather of a plant is fetched, stored and turned into a yield forecast.

## Requirements

### Requirement: Weather of a day
For an installation with a location, `GET /api/installations/:id/weather?date=` SHALL return the hourly cloud cover in percent and the direct and diffuse radiation in W/m² of that local day from Open-Meteo. Without a location the weather SHALL be `null`.

#### Scenario: Day long ago
- **WHEN** the weather of a day two years ago is requested
- **THEN** it comes from the archive of Open-Meteo

#### Scenario: Service not available
- **WHEN** Open-Meteo does not answer
- **THEN** the response is `502` with a message that names the service, and the power curve is not affected

### Requirement: Weather is stored
Every hour the hub SHALL write the weather of each enabled installation with a location to all enabled databases: the fields `cloud_cover` (integer), `direct_radiation` and `diffuse_radiation` (float) with the tag `system`. The measurement SHALL default to `open_meteo` and `system` to the name of the installation. Hours in the future SHALL NOT be written.

#### Scenario: Taking over from open-meteo-exporter
- **GIVEN** an installation whose weather settings name the measurement and the `system` of an exporter
- **WHEN** the hub writes the weather
- **THEN** the points continue the exporter's series

#### Scenario: Gap
- **WHEN** the hub starts again after two weeks
- **THEN** the weather of these two weeks is written

#### Scenario: Failed write
- **WHEN** a database refuses the weather
- **THEN** the other databases get it, the message is logged and part of the weather response, and the next run tries again

### Requirement: Yield forecast
For an installation with location, tilt, azimuth and power, `GET /api/installations/:id/forecast` SHALL return the expected yield of today and tomorrow and the expected power of today. With several roofs, both SHALL be the sum over the roofs. Otherwise the forecast SHALL be `null`.

#### Scenario: Forecast
- **WHEN** an irradiance of 500 W/m² on the modules is forecast for one hour and the plant has 10 kWp
- **THEN** this hour adds 4 kWh to the expected yield

#### Scenario: Two roofs
- **WHEN** for one hour 500 W/m² are forecast on a roof of 6 kWp and 250 W/m² on one of 4 kWp
- **THEN** this hour adds 2.4 + 0.8 = 3.2 kWh to the expected yield

#### Scenario: Values of one roof are missing
- **WHEN** hours of tomorrow are missing for one of the roofs
- **THEN** there is no expected yield for tomorrow

### Requirement: Restraint with the weather service
Without a location, the hub SHALL NOT contact the weather service. The location SHALL be rounded to two decimals before it is sent, and answers SHALL be cached for 30 minutes.

#### Scenario: No location entered
- **WHEN** no installation has a location
- **THEN** no request goes to Open-Meteo
