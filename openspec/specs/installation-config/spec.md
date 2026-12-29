# installation-config Specification

## Purpose

How installations are configured, validated and stored.

## Requirements

### Requirement: Installation settings
Each installation SHALL have:
- a stable id
- a unique name (1–64 characters, stored as the `system` tag)
- an enabled flag
- a poll interval in seconds (60–86400, default 600)
- a source type, `ftp` or `local`

For `ftp`, it SHALL also have a host, a port (default 21), a username, a password and a directory. For `local`, it SHALL have a directory.

#### Scenario: Create FTP installation
- **WHEN** the user creates an installation named `Dach` with source `ftp`, host `10.0.0.5`, directory `/` and no interval
- **THEN** it is stored with a new id, enabled, with interval 600 and port 21

#### Scenario: Duplicate name rejected
- **WHEN** an installation named `Dach` exists and the user creates or renames another one to `dach`
- **THEN** the request is rejected with `400` and a message that the name is already in use (names are compared case-insensitively)

#### Scenario: Invalid values rejected
- **WHEN** the user saves an installation with interval 10, or source `ftp` without a host
- **THEN** the request is rejected with `400`, the response names each invalid field, and nothing is stored

### Requirement: Persistent storage
The service SHALL store all installation and database settings in one file in `DATA_DIR`. A write SHALL either fully succeed or leave the previous file unchanged, and the file SHALL be readable only by the service user. Settings SHALL survive restarts.

#### Scenario: Restart keeps configuration
- **WHEN** two installations were created and the container is restarted with the same data volume
- **THEN** both installations and the database settings are present after start-up

#### Scenario: Unreadable config file
- **WHEN** the config file exists but is not valid
- **THEN** the service logs the error and exits with a non-zero code, without overwriting the file

### Requirement: Secrets are write-only
The configuration API SHALL never return FTP passwords. It SHALL instead report whether each one is set. When a save request leaves a secret out, the stored value SHALL be kept. An explicit empty value SHALL clear it.

#### Scenario: Reading an installation
- **WHEN** the UI loads installation `Dach`, whose FTP password is set
- **THEN** the response has `passwordSet: true` and no password value

#### Scenario: Saving without touching the password
- **WHEN** the user changes only the interval of `Dach`
- **THEN** the stored FTP password is unchanged

### Requirement: Configuration API
Behind authentication, the service SHALL offer:
- `GET/POST /api/installations`
- `GET/PUT/DELETE /api/installations/:id`

All of them SHALL use JSON. Successful changes SHALL be persisted before the response is sent. An unknown id SHALL return `404`.

#### Scenario: Delete installation
- **WHEN** the user deletes installation `Scheune`
- **THEN** the response is `204`, it no longer appears in `GET /api/installations`, and its scheduling stops

### Requirement: Renaming warns about the system tag
Renaming an installation SHALL be allowed. The API response and the UI SHALL state that new data will be written under the new `system` tag while old data stays under the old name.

#### Scenario: Rename
- **WHEN** the user renames `PV-Anlage` to `Dach`
- **THEN** the rename is saved, later imports write `system=Dach`, and the user is shown the tag warning before confirming

### Requirement: FTP connection test
`POST /api/installations/test` (authenticated) SHALL try the given source settings without storing them. It SHALL log in, list the directory, and report whether `base_vars.js` is present and how many inverters it defines. A missing password with a given `installationId` SHALL use that installation's stored password. The test SHALL time out after 15 s.

#### Scenario: Successful FTP test
- **WHEN** the user tests host `10.0.0.5`, directory `/` with valid credentials
- **THEN** the result is `ok` with `baseVarsFound: true` and the number of inverters

#### Scenario: Wrong FTP password
- **WHEN** the user tests with a wrong password
- **THEN** the result is `error` with the server's login error message, and nothing is stored

#### Scenario: Unreachable host
- **WHEN** the host does not answer
- **THEN** the result is `error` with a timeout message after at most 15 s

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

### Requirement: Web page as source
Besides `ftp` and `local`, an installation SHALL accept the source type `http` with an address that starts with `http://` or `https://`. The address SHALL be stored as the folder it points to. An address that contains a user or password SHALL be rejected.

#### Scenario: Address of a page
- **WHEN** the user enters `https://example.org/pv/index.html?lang=de`
- **THEN** `https://example.org/pv/` is stored

#### Scenario: Not a Solar-Log
- **WHEN** the user tests an address where no `base_vars.js` exists
- **THEN** the result is an error that names the address

### Requirement: Observed installations
An installation SHALL have an optional flag that marks it as someone else's plant. The flag SHALL NOT change how data is imported or stored.

#### Scenario: Default
- **WHEN** an installation is saved without the flag
- **THEN** it counts as an own plant

### Requirement: Site of a plant
The optional plant facts SHALL include latitude, longitude, tilt (0–90 degrees) and azimuth (0 = south, -90 = east, 90 = west). Latitude and longitude SHALL only be accepted together. Tilt and azimuth SHALL only be accepted together, with the location and with the installed power.

#### Scenario: Incomplete site
- **WHEN** the user enters only the latitude
- **THEN** the request is rejected with `400` and names the longitude

#### Scenario: Location only
- **WHEN** the user enters latitude and longitude and nothing else
- **THEN** the installation is stored and the hub fetches its weather

#### Scenario: Incomplete angles
- **WHEN** the user enters only the tilt
- **THEN** the request is rejected with `400` and names each missing field

### Requirement: Warning settings of a plant
An installation SHALL have optional settings for warnings: whether they are on, and the threshold in percent (10–95). Without them, warnings SHALL be on for own plants and off for observed ones, with a threshold of 60 %.

#### Scenario: Older configuration
- **WHEN** a `config.json` of version 5 is loaded
- **THEN** it is upgraded to version 6 without recipients, and all installations keep their settings

### Requirement: Names of the stored weather
An installation SHALL have two optional settings for the stored weather: the measurement and the value of the tag `system`. A save request without them SHALL keep the stored ones, and empty values SHALL mean the defaults.

#### Scenario: Older configuration
- **WHEN** a `config.json` of version 6 is loaded
- **THEN** it is upgraded to version 7, and all installations keep their settings

### Requirement: Storing only the location
`PUT /api/installations/:id/location` SHALL store the given latitude and longitude and SHALL leave every other setting of the installation as it is. Both values SHALL be required and checked like in the form.

#### Scenario: Other plant facts stay
- **GIVEN** an installation with power and remuneration
- **WHEN** only its location is stored
- **THEN** power and remuneration are unchanged

#### Scenario: Location incomplete
- **WHEN** the longitude is missing
- **THEN** the request is rejected with `400` and names the longitude

#### Scenario: Reader
- **WHEN** a user without write access sends a location
- **THEN** the request is rejected with `403`

### Requirement: Several roofs
Instead of one tilt and azimuth, the plant facts SHALL accept 2 to 10 roofs, each with its own power in kWp, tilt and azimuth. All three SHALL be required for every roof, and the location as well. The installed power SHALL then be the sum of the roofs. A list with a single roof SHALL be stored as power, tilt and azimuth of the plant.

#### Scenario: East-west roof
- **WHEN** the user saves a roof of 5 kWp facing east and one of 4 kWp facing west
- **THEN** both are stored and the installed power is 9 kWp

#### Scenario: Incomplete roof
- **WHEN** the second roof has no tilt
- **THEN** the request is rejected with `400` and names the tilt of the second roof

#### Scenario: Older configuration
- **WHEN** a `config.json` of version 7 is loaded
- **THEN** it is upgraded to version 8, and all installations keep their power, tilt and azimuth

### Requirement: Facts from the source by API
`GET /api/installations/:id/plant-info` (authenticated) SHALL return the facts that the last import since the start of the service read from the source, or `null` before the first one. It SHALL NOT return the operator or the e-mail address. The facts SHALL NOT change the stored plant facts.

#### Scenario: After an import
- **WHEN** an import has read `base_vars.js`
- **THEN** the answer has the facts from that file

#### Scenario: No import yet
- **WHEN** no import has run since the start
- **THEN** the answer is `null` in `info`
