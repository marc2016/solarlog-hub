## MODIFIED Requirements

### Requirement: Protected routes
Every `/api` route except `POST /api/login` and `GET` requests to the routes under `/api/public` SHALL require a valid session and SHALL return `401` without one, however its path is written in the request. `GET /health` SHALL stay public. The UI's static files SHALL be served without a session, and the UI SHALL show the login form until it has a session.

#### Scenario: No session
- **WHEN** a client without a cookie calls `GET /api/installations`
- **THEN** the response is `401`

#### Scenario: Encoded path
- **WHEN** a client without a cookie calls `GET /%61pi/installations`
- **THEN** the response is `401`

#### Scenario: Private route behind a public path
- **WHEN** a client without a cookie calls `GET /api/public/../installations` or `GET /api/public/%2e%2e/installations`
- **THEN** the response contains no installations

### Requirement: Roles
Every user SHALL have the role `read` or `write`; `admin` SHALL have `write`. A user with `read` SHALL be able to read everything except the users and the public links and to log out. Every other request of that user SHALL be answered with `403` and SHALL change nothing. A changed role SHALL apply from the next request on. `GET /api/session` SHALL report the name and role of the user.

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
