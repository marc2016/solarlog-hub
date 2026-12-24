# upgrade Specification

## Purpose

How a solarlog-exporter setup moves to Solarlog Hub without losing settings or data.

## Requirements

### Requirement: Compose examples
The repository SHALL hold working compose files for: the hub with InfluxDB 2, the hub with an existing InfluxDB, the hub with InfluxDB 2 and Grafana, and the switch from solarlog-exporter.

#### Scenario: Valid files
- **WHEN** `docker compose config` runs on each example with the documented `.env`
- **THEN** it reports no error

### Requirement: Switch from the exporter's compose file
The migration compose file SHALL replace the compose file of solarlog-exporter 2 in the same folder, and SHALL reuse its `.env`, its InfluxDB volume and its configuration volume.

#### Scenario: Switch in place
- **GIVEN** a running solarlog-exporter 2 with an installation and imported data
- **WHEN** its compose file is replaced by the migration file and `docker compose up -d --remove-orphans` runs
- **THEN** the hub shows the same installation and InfluxDB connection, imports successfully, and the bucket holds the same points

### Requirement: Exporter configuration is upgraded
On start-up with a version 1 `config.json`, written by solarlog-exporter 2, the service SHALL keep all installations unchanged, turn the InfluxDB settings into one enabled `influxdb2` database named `InfluxDB`, and store the result as version 2. It SHALL first save the original as `config.v1.json`, readable only by the service user.

#### Scenario: Upgrade
- **GIVEN** a version 1 file with two installations and InfluxDB settings
- **WHEN** the hub starts
- **THEN** both installations keep id, name, source and password, one database holds the InfluxDB settings including the token, and `config.v1.json` equals the original file

#### Scenario: InfluxDB was never set up
- **WHEN** the version 1 file lacks the URL, organisation or bucket
- **THEN** no database is created and the log says so

#### Scenario: Invalid file
- **WHEN** the file is not valid
- **THEN** the service exits with a non-zero code and changes no file

### Requirement: Settings of the Python version are imported
When no config file exists at start-up, the service SHALL create one installation from `SOLAR_LOG_NAME` (default `PV-Anlage`) and either `FTP_HOST`, `FTP_USERNAME`, `FTP_PASSWORD`, `FTP_DIRECTORY` or `DIRECTORY`, and one InfluxDB database from `INFLUXDB_HOST`, `INFLUXDB_PORT` (default 8086), `INFLUXDB_ORG`, `INFLUXDB_BUCKET` and `INFLUXDB_TOKEN`.

#### Scenario: Upgrade from the Python version
- **GIVEN** no config file and `.env` with `SOLAR_LOG_NAME=PV-Anlage`, `FTP_HOST=10.0.0.5`, `FTP_DIRECTORY=/`
- **WHEN** the service starts
- **THEN** the config file holds one enabled FTP installation `PV-Anlage`, and its imports continue under system `PV-Anlage`

#### Scenario: Incomplete InfluxDB variables
- **WHEN** `INFLUXDB_HOST` is set but `INFLUXDB_BUCKET` is missing
- **THEN** no database is created and the log names the missing setting

### Requirement: Environment ignored once configured
Once a config file exists, the service SHALL ignore these variables and SHALL log one notice when any of them is set.

#### Scenario: Env ignored after first start
- **WHEN** the service starts with a config file and a different `FTP_HOST` in the environment
- **THEN** the stored installation is unchanged and a notice says the variables are ignored

### Requirement: Upgrades between hub versions
When the config file has an older version, the hub SHALL convert it on start-up and SHALL first save the original as `config.v<version>.json`, readable only by the service user. A file of a newer version SHALL be refused and left unchanged.

#### Scenario: Update of the image
- **WHEN** a hub with config version 2 is updated to an image that uses version 3
- **THEN** all installations and databases are kept and `config.v2.json` holds the original
