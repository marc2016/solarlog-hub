## ADDED Requirements

### Requirement: Roofs in the form
The form of an installation SHALL show power, tilt and azimuth of one roof and SHALL let the user add and remove roofs. With several roofs it SHALL show these fields for each roof and the power of all roofs together. The installation page SHALL show the forecast for plants with several roofs too.

#### Scenario: Add a roof
- **GIVEN** a plant with power, tilt and azimuth
- **WHEN** the user adds a roof
- **THEN** the stored values are those of the first roof, and the second one is empty

#### Scenario: Remove a roof
- **WHEN** the user removes one of two roofs
- **THEN** the form shows the remaining one as that of a plant with a single roof
