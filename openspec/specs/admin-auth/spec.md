# admin-auth Specification

## Purpose

How access to the web interface and its API is protected by users with a password and a role, and by a session.

## Requirements

### Requirement: Admin password from environment
The admin password SHALL come from `ADMIN_PASSWORD`. When it is unset or empty, the service SHALL still run imports, SHALL log a warning, and SHALL answer every UI and `/api` request except `GET /health` with `503` and a message to set `ADMIN_PASSWORD`.

#### Scenario: Password not set
- **WHEN** the service runs without `ADMIN_PASSWORD` and a browser opens the UI
- **THEN** a page explains that `ADMIN_PASSWORD` must be set, and installations keep being imported

### Requirement: Login
`POST /api/login` with a user name and the correct password SHALL create a session and set it as an `HttpOnly`, `SameSite=Strict` cookie that lasts 7 days. The user `admin` SHALL always exist with the value of `ADMIN_PASSWORD` as its password. A login without a user name SHALL be taken as `admin`. User names SHALL be compared without regard to case. A wrong password and an unknown user SHALL both return `401` with the same message. Passwords SHALL be compared in constant time.

#### Scenario: Correct password
- **WHEN** the user logs in as `admin` with the value of `ADMIN_PASSWORD`
- **THEN** the response is `204` with a session cookie, and later API calls with that cookie succeed

#### Scenario: Wrong password
- **WHEN** the user logs in with a wrong password
- **THEN** the response is `401` and no cookie is set

#### Scenario: Update of an existing installation
- **WHEN** the hub starts for the first time with this version and an unchanged `.env`
- **THEN** `admin` can log in with the previous password and may change everything

### Requirement: Brute-force throttling
After 5 failed logins from one client address within 15 minutes, further login attempts from that address SHALL be answered with `429` until the window has passed. Attempts that are still being checked SHALL count. A successful login SHALL clear only the failures of the same user.

#### Scenario: Too many attempts
- **WHEN** a client sends a 6th wrong password within 15 minutes
- **THEN** the response is `429`, even if the password is now correct

#### Scenario: Own login between the attempts
- **WHEN** a client fails 4 times as `admin`, logs in as `anna` and fails once more as `admin`
- **THEN** the next attempt is answered with `429`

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

### Requirement: Logout and invalidation
`POST /api/logout` SHALL end the current session. Sessions SHALL be kept in memory, so all of them end when the service restarts or `ADMIN_PASSWORD` changes. Deleting a user SHALL end all of the user's sessions, and a new password SHALL end all of them except the one that made the change.

#### Scenario: Logout
- **WHEN** the user logs out and then calls `GET /api/installations` with the old cookie
- **THEN** the response is `401`

#### Scenario: Deleted user
- **WHEN** `anna` is logged in and is deleted
- **THEN** the next request of `anna` is answered with `401`

### Requirement: CSRF protection for changes
Requests that change state (`POST`, `PUT`, `DELETE` under `/api`) SHALL be rejected with `403` unless their `Origin` header (or, without it, their `Referer` header) matches the host the request was sent to.

#### Scenario: Cross-site request
- **WHEN** a page on another origin makes the logged-in browser send `DELETE /api/installations/1`
- **THEN** the response is `403` and nothing is deleted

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

### Requirement: User management
A user with `write` SHALL be able to list, create, change and delete users under `/api/users`. A user SHALL have a unique name of 1 to 64 characters and a password of at least 8 characters. `admin` SHALL be listed, but SHALL NOT be changed or deleted here, and its name SHALL NOT be available for others. Nobody SHALL delete their own account or change their own role.

#### Scenario: Create a reader
- **WHEN** `admin` creates `anna` with a password and the role `read`
- **THEN** `anna` can log in

#### Scenario: Name taken
- **WHEN** a user named `Admin` or a second `anna` is created
- **THEN** the response is `400` with an error for the name

#### Scenario: Own account
- **WHEN** a user deletes the own account or takes away the own write access
- **THEN** the response is `409` and nothing changes

### Requirement: Stored users
Users SHALL be stored in `users.json` in the data directory, readable only by the user of the service, with passwords only as salted hashes. Neither passwords nor hashes SHALL appear in an answer or a log. An unreadable `users.json` SHALL stop the start with a message and SHALL NOT be overwritten.

#### Scenario: Look into the file
- **WHEN** `anna` was created with the password `sonnenschein`
- **THEN** `users.json` contains `anna` and not `sonnenschein`
