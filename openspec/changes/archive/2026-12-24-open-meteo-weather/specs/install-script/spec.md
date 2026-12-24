## ADDED Requirements

### Requirement: Weather exporters move into the hub
With a hub and services of open-meteo-exporter in the compose file, the script SHALL offer to move them into the hub. It SHALL update the hub, set location, measurement and `system` of the matching installations, and switch off the moved services in `docker-compose.override.yml` without changing the compose file. Coordinates that an installation already has SHALL be kept. The way back SHALL start the moved services that ran before.

#### Scenario: Hub from an earlier switch
- **GIVEN** a hub that replaced several exporters, and a weather exporter for each plant
- **WHEN** the user moves the weather exporters
- **THEN** each installation has the location of its weather exporter, and no weather exporter runs

#### Scenario: No matching plant
- **WHEN** a weather exporter fits no installation
- **THEN** it keeps running and the script names its coordinates

#### Scenario: Own override file
- **WHEN** an override file exists that the script did not write
- **THEN** the settings are moved, and the script names the services to remove by hand
