# reference-comparison Specification

## Purpose

How the yield of a plant is compared with other plants and with expected values from public services.

## Requirements

### Requirement: Comparison per kWp
`GET /api/installations/:id/comparison` SHALL return the daily yields of the last 30 complete days in kWh per kWp for the installation and for every other installation with a known power. Without the installation's own power, the comparison SHALL be `null`.

#### Scenario: Different sizes
- **WHEN** a plant of 10 kWp yields 20 kWh and one of 5 kWp yields 10 kWh on the same day
- **THEN** both have the value 2 for that day

### Requirement: Expected yield
For an installation with a site, the comparison SHALL include the expected yield per day from the satellite irradiance of Open-Meteo, the share of it that was reached, and the long-term average of the current month from PVGIS. Gaps of up to 3 hours in the irradiance SHALL be interpolated; days with longer gaps SHALL be left out.

#### Scenario: Share of the expected yield
- **WHEN** a plant yielded 90 kWh/kWp on days with an expected yield of 100 kWh/kWp in total
- **THEN** the share is 90 %

#### Scenario: Service not available
- **WHEN** a service does not answer
- **THEN** the comparison still contains the plants, together with a message about the service

### Requirement: Restraint with outside services
Without location, tilt and azimuth, the comparison SHALL NOT contact any reference service. The location SHALL be rounded to two decimals before it is sent, and answers SHALL be cached for at least 6 hours.

#### Scenario: No site entered
- **WHEN** the comparison of a plant without tilt and azimuth is opened
- **THEN** the comparison sends no request except to the database

### Requirement: Expected yield of several roofs
For an installation with several roofs, the expected yield per kWp and the long-term average SHALL be the means over the roofs, weighted by their power. A day SHALL be left out when it is missing for one of the roofs.

#### Scenario: Different power
- **WHEN** 4 kWh/kWp are expected on a roof of 6 kWp and 2 kWh/kWp on one of 4 kWp
- **THEN** 3.2 kWh/kWp are expected for the plant
