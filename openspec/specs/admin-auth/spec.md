# admin-auth Specification

## Purpose

How access to the web interface and its API is protected by a password and a session.

## Requirements

### Requirement: Admin password from environment
The admin password SHALL come from `ADMIN_PASSWORD`. When it is unset or empty, the service SHALL still run imports, SHALL log a warning, and SHALL answer every UI and `/api` request except `GET /health` with `503` and a message to set `ADMIN_PASSWORD`.

#### Scenario: Password not set
- **WHEN** the service runs without `ADMIN_PASSWORD` and a browser opens the UI
- **THEN** a page explains that `ADMIN_PASSWORD` must be set, and installations keep being imported

### Requirement: Login
`POST /api/login` with the correct password SHALL create a session and set it as an `HttpOnly`, `SameSite=Strict` cookie that lasts 7 days. A wrong password SHALL return `401`. Passwords SHALL be compared in constant time.

#### Scenario: Correct password
- **WHEN** the user logs in with the value of `ADMIN_PASSWORD`
- **THEN** the response is `204` with a session cookie, and later API calls with that cookie succeed

#### Scenario: Wrong password
- **WHEN** the user logs in with a wrong password
- **THEN** the response is `401` and no cookie is set

### Requirement: Brute-force throttling
After 5 failed logins from one client address within 15 minutes, further login attempts from that address SHALL be answered with `429` until the window has passed.

#### Scenario: Too many attempts
- **WHEN** a client sends a 6th wrong password within 15 minutes
- **THEN** the response is `429`, even if the password is now correct

### Requirement: Protected routes
Every `/api` route except `POST /api/login` SHALL require a valid session and SHALL return `401` without one. `GET /health` SHALL stay public. The UI's static files SHALL be served without a session, and the UI SHALL show the login form until it has a session.

#### Scenario: No session
- **WHEN** a client without a cookie calls `GET /api/installations`
- **THEN** the response is `401`

### Requirement: Logout and invalidation
`POST /api/logout` SHALL end the current session. Sessions SHALL be kept in memory, so all of them end when the service restarts or `ADMIN_PASSWORD` changes.

#### Scenario: Logout
- **WHEN** the user logs out and then calls `GET /api/installations` with the old cookie
- **THEN** the response is `401`

### Requirement: CSRF protection for changes
Requests that change state (`POST`, `PUT`, `DELETE` under `/api`) SHALL be rejected with `403` unless their `Origin` header (or, without it, their `Referer` header) matches the host the request was sent to.

#### Scenario: Cross-site request
- **WHEN** a page on another origin makes the logged-in browser send `DELETE /api/installations/1`
- **THEN** the response is `403` and nothing is deleted
