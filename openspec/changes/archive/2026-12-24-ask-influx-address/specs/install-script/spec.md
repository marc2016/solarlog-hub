## MODIFIED Requirements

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

## ADDED Requirements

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
