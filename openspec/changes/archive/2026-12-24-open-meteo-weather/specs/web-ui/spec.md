## ADDED Requirements

### Requirement: Weather next to the power curve
For an installation with a location, the installation page SHALL show radiation and cloud cover of the selected day below the power curve, on the same time axis, and as a table. It SHALL name Open-Meteo as the source. When the weather cannot be loaded or stored, a message SHALL say so and the power curve SHALL stay.

#### Scenario: Weak day
- **WHEN** the user selects a day with little yield
- **THEN** the page shows the clouds and the radiation of that day

### Requirement: Forecast on the installation page
With location, tilt, azimuth and power, the installation page SHALL show the expected yield of today and tomorrow and draw the expected power into today's curve of all inverters together. The form SHALL say which facts are needed for what, and that the rounded location is sent to the services.

#### Scenario: Before the first import of the day
- **WHEN** today has no stored values yet
- **THEN** the curve of today shows the forecast alone
