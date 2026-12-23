## ADDED Requirements

### Requirement: Optional plant facts
An installation SHALL accept these plant facts, each of them optional:
- feed-in tariff in cents per kWh (0–100)
- purchase cost in euros
- share of self-consumption in percent (0–100)
- electricity price in cents per kWh (0–200)
- installed power in kWp
- commissioning date

#### Scenario: Nothing entered
- **WHEN** the user saves an installation and leaves all plant facts empty
- **THEN** it is stored without plant facts and behaves as before

### Requirement: Checks on plant facts
Numbers SHALL be accepted with a decimal comma. A save request without plant facts SHALL keep the stored ones. A cost or a self-consumption share SHALL require a tariff, and a self-consumption share SHALL require an electricity price.

#### Scenario: Ambiguous number
- **WHEN** the user enters `12.500` as the cost
- **THEN** the request is rejected with `400` and a message to leave out the thousands separator
