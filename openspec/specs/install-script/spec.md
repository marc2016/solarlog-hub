# install-script Specification

## Purpose

How the script detects, installs, switches and updates a setup.

## Requirements

### Requirement: Detected setup is listed
`install.sh` SHALL list for the current folder the compose file, the names of the variables set in `.env`, each service with its kind and state, the volumes and the plants, and SHALL name exporter and hub containers that run from elsewhere. It SHALL NOT show the value of a password or token it found.

#### Scenario: Folder of solarlog-exporter 2
- **GIVEN** a running solarlog-exporter 2 with the installation `Hausdach` and an InfluxDB 2
- **WHEN** the script starts in its folder
- **THEN** it lists both services as running and the plant `Hausdach`, and no secret

### Requirement: Menu with matching actions
The script SHALL offer only actions that fit the detected setup: a new installation without a compose file, the switch and logs with an exporter, and update, logs and, after a switch by the script, the way back with a hub. It SHALL ask for consent before it changes anything.

#### Scenario: No consent
- **WHEN** the user picks the switch and declines
- **THEN** no file and no container is changed

### Requirement: Switch keeps the setup
The switch SHALL load the image first, copy the files it changes to `solarlog-hub-sicherung/`, replace only the exporter's image in the compose file and restart only that service. For the Python version it SHALL add port, password and a `/data` volume in `docker-compose.override.yml`. It SHALL NOT delete volumes or stored data.

#### Scenario: Adapted compose file
- **GIVEN** solarlog-exporter 2 with an own port and a further service
- **WHEN** the switch runs
- **THEN** the hub answers on the same port with the same installations and InfluxDB connection, and the other containers were not restarted

#### Scenario: Python version
- **GIVEN** the Python version configured in `.env` with InfluxDB 2
- **WHEN** the switch runs
- **THEN** the hub has one installation and one database from these variables, and the chosen password works

#### Scenario: Hub does not start
- **WHEN** the hub does not become healthy after the switch
- **THEN** the script shows its log and offers to go back to the exporter

### Requirement: Unsuitable setups are refused
When the switch cannot be done safely, the script SHALL name the reason and the guide and change nothing. This covers an exporter 2 or hub next to other exporters, an own build or start command of a single exporter, for the Python version InfluxDB 1, a mounted `/data` and an existing override file, and for several exporters different target databases or equal plant names.

#### Scenario: InfluxDB 1
- **WHEN** the switch is picked for a Python version that writes to an InfluxDB 1 in the same compose file
- **THEN** the script says that the hub needs InfluxDB 2, and the compose file is unchanged

### Requirement: Way back to the exporter
The script SHALL restore the compose file and the exporter's `config.json` from before its switch, and SHALL first keep a copy of the hub's files and configuration.

#### Scenario: Back after a switch
- **WHEN** the user picks the way back
- **THEN** the compose file equals the original and the exporter runs with its installations

### Requirement: New installation and update
In a folder without a compose file the script SHALL install the hub, with InfluxDB 2 or for an existing one, with generated secrets in an `.env` readable only by its owner. It SHALL keep values that an existing `.env` already holds, except the port. The update SHALL load the current image and restart only the hub.

#### Scenario: New installation
- **WHEN** the user installs the hub with InfluxDB 2 and enters a port and a password
- **THEN** the hub answers on that port, accepts the password and has the InfluxDB connection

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
When the exporters write to an address, the script SHALL list whether it belongs to this machine and which InfluxDB version answers. When folders of named volumes are missing but folders of the same name lie next to the compose file, the script SHALL offer to change these paths, after a backup.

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

### Requirement: The user picks the InfluxDB of the hub
Unless the exporters use an InfluxDB of their own compose file, the switch SHALL ask which one the hub uses: the exporters' address, another address to be entered, an InfluxDB service of the compose file, or a running InfluxDB container on this machine. It SHALL accept only an InfluxDB 2, and SHALL warn when the exporters' token, organisation or bucket are not valid there.

#### Scenario: Database has a new address
- **GIVEN** exporters that write to an address where nothing answers any more
- **WHEN** the user enters the new address of the InfluxDB 2
- **THEN** the hub writes there with the exporters' token, organisation and bucket

#### Scenario: Container on this machine
- **GIVEN** an InfluxDB 2 container that does not belong to the compose file
- **WHEN** the user picks it
- **THEN** the hub reaches it by its published port, or else by its Docker network

### Requirement: Effects of another InfluxDB are named
The switch SHALL name the other services that keep writing to the exporters' old address. When a container cannot reach the picked InfluxDB, the script SHALL restore the previous files.

#### Scenario: Other services stay behind
- **WHEN** the hub gets another address than the one that a further service writes to
- **THEN** the script names this service before it asks for consent

### Requirement: Docker network without a free range
When Docker has no address range left for the network it has to create, the script SHALL give that network a range that neither Docker nor the machine uses, and SHALL say so. It SHALL NOT remove networks.

#### Scenario: All ranges are used
- **GIVEN** a machine on which `docker network create` fails for lack of address ranges
- **WHEN** the user switches or installs the hub
- **THEN** the hub starts in a network with a fixed range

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

### Requirement: The script keeps itself up to date
On start the script SHALL compare itself with the version on `main`, replace its own file when they differ, and continue with the new version. It SHALL NOT do so when `HUB_UPDATE=no` is set or its file is tracked by git. It SHALL NOT update the hub without being asked.

#### Scenario: Newer version
- **WHEN** the script starts and `main` holds another version
- **THEN** the file is replaced with the same mode, and the menu is that of the new version

### Requirement: A failed self-update does no harm
When the newest version cannot be loaded, is incomplete or cannot be stored, the script SHALL say so and continue with the present version.

#### Scenario: No network
- **WHEN** the download fails
- **THEN** the file is unchanged and the script continues

#### Scenario: Download cut off
- **WHEN** only a part of the new version arrives
- **THEN** the file is unchanged and the script continues
