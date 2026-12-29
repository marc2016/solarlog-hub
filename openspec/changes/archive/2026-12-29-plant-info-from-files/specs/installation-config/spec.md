## ADDED Requirements

### Requirement: Facts from the source by API
`GET /api/installations/:id/plant-info` (authenticated) SHALL return the facts that the last import since the start of the service read from the source, or `null` before the first one. It SHALL NOT return the operator or the e-mail address. The facts SHALL NOT change the stored plant facts.

#### Scenario: After an import
- **WHEN** an import has read `base_vars.js`
- **THEN** the answer has the facts from that file

#### Scenario: No import yet
- **WHEN** no import has run since the start
- **THEN** the answer is `null` in `info`
