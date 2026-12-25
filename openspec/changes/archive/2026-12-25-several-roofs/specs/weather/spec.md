## MODIFIED Requirements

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
