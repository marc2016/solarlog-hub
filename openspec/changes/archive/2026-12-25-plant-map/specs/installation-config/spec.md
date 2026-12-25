## ADDED Requirements

### Requirement: Storing only the location
`PUT /api/installations/:id/location` SHALL store the given latitude and longitude and SHALL leave every other setting of the installation as it is. Both values SHALL be required and checked like in the form.

#### Scenario: Other plant facts stay
- **GIVEN** an installation with power and remuneration
- **WHEN** only its location is stored
- **THEN** power and remuneration are unchanged

#### Scenario: Location incomplete
- **WHEN** the longitude is missing
- **THEN** the request is rejected with `400` and names the longitude

#### Scenario: Reader
- **WHEN** a user without write access sends a location
- **THEN** the request is rejected with `403`
