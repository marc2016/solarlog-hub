## MODIFIED Requirements

### Requirement: Unsuitable setups are refused
When the switch cannot be done safely, the script SHALL name the reason and the guide and change nothing. This covers an exporter 2 or hub next to other exporters, an own build or start command of a single exporter, for the Python version InfluxDB 1, a mounted `/data` and an existing override file, and for several exporters different target databases or equal plant names.

#### Scenario: InfluxDB 1
- **WHEN** the switch is picked for a Python version that writes to an InfluxDB 1 in the same compose file
- **THEN** the script says that the hub needs InfluxDB 2, and the compose file is unchanged

## ADDED Requirements

### Requirement: Several exporters become one hub
For a compose file with several exporters of the Python version the script SHALL offer to replace all of them by one hub with one installation per exporter with FTP access, and their common InfluxDB. It SHALL leave the compose file and the other services unchanged, and the way back SHALL start exactly the exporters that ran before.

#### Scenario: Switch
- **GIVEN** three running exporters, an InfluxDB 2 and a further service in one compose file
- **WHEN** the user picks the switch
- **THEN** one hub runs with three installations and their FTP access, no exporter container is left, and the other containers were not restarted

#### Scenario: Nothing runs
- **WHEN** no container of the compose file exists
- **THEN** the script says so, and warns before the switch that InfluxDB is started too and where its data is expected

### Requirement: InfluxDB is identified before several exporters are moved
The script SHALL list where each InfluxDB service keeps its data and whether that place exists. Before it moves several exporters it SHALL check the version of their InfluxDB by its image, not its tag, and SHALL change nothing unless it is version 2.

#### Scenario: Tag latest
- **WHEN** `influxdb:latest` is not InfluxDB 2
- **THEN** the script says so, names `influxdb:2` and changes nothing
