## MODIFIED Requirements

### Requirement: Roles
Every user SHALL have the role `read` or `write`; `admin` SHALL have `write`. A user with `read` SHALL be able to read everything except the users, the public links and the backups of a Solar-Log, and to log out. Every other request of that user SHALL be answered with `403` and SHALL change nothing. A changed role SHALL apply from the next request on. `GET /api/session` SHALL report the name and role of the user.

#### Scenario: Reader changes a plant
- **WHEN** a user with `read` sends `PUT /api/installations/1`
- **THEN** the response is `403` and the installation stays as it is

#### Scenario: Reader starts an import
- **WHEN** a user with `read` sends `POST /api/installations/1/import`
- **THEN** the response is `403` and no import starts

#### Scenario: Reader looks at a plant
- **WHEN** a user with `read` calls `GET /api/installations`
- **THEN** the response is `200` with all installations

#### Scenario: Reader asks for the public links
- **WHEN** a user with `read` calls `GET /api/shares`
- **THEN** the response is `403`

#### Scenario: Reader and backups
- **WHEN** a user with `read` calls `GET /api/installations/1/backups`
- **THEN** the response is `403`
