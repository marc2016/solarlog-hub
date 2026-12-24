## ADDED Requirements

### Requirement: Warning settings of a plant
An installation SHALL have optional settings for warnings: whether they are on, and the threshold in percent (10–95). Without them, warnings SHALL be on for own plants and off for observed ones, with a threshold of 60 %.

#### Scenario: Older configuration
- **WHEN** a `config.json` of version 5 is loaded
- **THEN** it is upgraded to version 6 without recipients, and all installations keep their settings
