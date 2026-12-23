## ADDED Requirements

### Requirement: Upgrades between hub versions
When the config file has an older version, the hub SHALL convert it on start-up and SHALL first save the original as `config.v<version>.json`, readable only by the service user. A file of a newer version SHALL be refused and left unchanged.

#### Scenario: Update of the image
- **WHEN** a hub with config version 2 is updated to an image that uses version 3
- **THEN** all installations and databases are kept and `config.v2.json` holds the original
