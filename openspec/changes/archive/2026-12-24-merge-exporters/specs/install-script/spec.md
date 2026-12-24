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

When that InfluxDB is not running, has no data in its place on this machine and does not set itself up on the first start, the script SHALL name the place and change nothing.

#### Scenario: Data is on another machine
- **GIVEN** a compose file copied to a new machine, with an InfluxDB volume that points to a folder missing there
- **WHEN** the user picks the switch
- **THEN** the script names the missing folder and changes nothing

#### Scenario: Tag latest
- **WHEN** `influxdb:latest` is not InfluxDB 2
- **THEN** the script says so, names `influxdb:2` and changes nothing

### Requirement: Setup copied from another machine
When the exporters write to an address, the script SHALL list whether it belongs to this machine and which InfluxDB version answers. If the compose file also holds an InfluxDB that the address does not reach, the script SHALL ask which of the two the hub shall use, and name the other services that keep writing to the address. When folders of named volumes are missing but folders of the same name lie next to the compose file, the script SHALL offer to change these paths, after a backup.

#### Scenario: Database stays on the other machine
- **WHEN** the user keeps the InfluxDB at the address and it is version 2
- **THEN** the hub writes to that address, and the InfluxDB of the compose file is not started

#### Scenario: Database moves with the copied folder
- **GIVEN** a volume that points to `/volume2/docker/data` and a copied folder `data` next to the compose file
- **WHEN** the user adjusts the paths, picks the switch and the InfluxDB of the compose file
- **THEN** InfluxDB starts with the copied data and the hub writes to it

#### Scenario: Nothing answers
- **WHEN** the user keeps the address and no InfluxDB 2 answers there
- **THEN** the script says so and changes nothing
