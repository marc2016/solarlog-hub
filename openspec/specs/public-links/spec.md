# public-links Specification

## Purpose

How a plant is shown to people without a login: links with an expiry, what they give access to, and how they end.

## Requirements

### Requirement: Links of an installation
A user with `write` SHALL be able to create, list and revoke public links under `/api/shares`. An installation MAY have several links. Each SHALL have a random token of at least 256 bits that says nothing about the installation, and MAY have a name of up to 64 characters.

#### Scenario: Two links
- **WHEN** a user with `write` creates a link for `Oma` and one for `Mieter` and revokes the first one
- **THEN** the link for `Mieter` still works, and the one for `Oma` does not

### Requirement: Link for all installations
A link SHALL be for one installation or, with `installationId` `null`, for all own installations. A link for all SHALL show the installations that exist at the time of the request, without observed ones. A request without `installationId` SHALL be refused and SHALL create no link.

#### Scenario: New plant
- **WHEN** a link for all exists and the installation `Garage` is added
- **THEN** the link shows `Garage` too

#### Scenario: Observed plant
- **WHEN** `Nachbar` is marked as observed
- **THEN** a link for all neither lists `Nachbar` nor returns its values

### Requirement: Expiry
Creating a link SHALL require `expiresOn`, the last day on which it is valid in `TIMEZONE`, or `null` for an unlimited link. A missing value, an invalid date and a day in the past SHALL be refused with `400`. An expired link SHALL stay in the list, marked as expired, until it is removed.

#### Scenario: Last day
- **WHEN** a link with `expiresOn` 2026-12-31 is opened on 2026-12-31 at 23:59 and on 2027-01-01 at 00:00
- **THEN** it works the first time, and the second answer is `404`

#### Scenario: Expiry forgotten
- **WHEN** a request to create a link has no `expiresOn`
- **THEN** the response is `400` and no link is created

### Requirement: Public values
`GET /api/public/:token` and the routes below it SHALL answer without a session. For one installation they SHALL return its name, the time zone, the current values, the power curve of a day, the daily yields of 30 days and the yields per month and year. For all installations, `GET /api/public/:token` SHALL return the time zone and the id and name of each, and `/api/public/:token/plants/:id` SHALL give the same values for one of them.

#### Scenario: Visitor
- **WHEN** a client without a cookie calls `GET /api/public/<token of Dach>`
- **THEN** the answer contains the name `Dach` and the time zone, and nothing else

#### Scenario: Other plant
- **WHEN** a visitor with the link of `Dach` asks for the values of `Scheune` by its id
- **THEN** the answer is `404`

### Requirement: Private values
Public answers SHALL NOT contain location, revenue, cost, source, import status or warnings, nor anything about installations the link is not for. The link of one installation SHALL NOT return its id. When a query fails, the answer SHALL NOT contain the original error.

#### Scenario: Database not reachable
- **WHEN** the database does not answer
- **THEN** the public answer is `502` with a text that contains neither an address nor the original error

### Requirement: Links that do not work
An unknown token, an expired link, a revoked link and the link of a deleted installation SHALL all be answered with the same `404`. Public answers SHALL NOT be stored by browsers or proxies, so that this applies from the next request on.

#### Scenario: Revoked
- **WHEN** a link is revoked and a visitor reloads the page
- **THEN** the answer is `404`

#### Scenario: Deleted installation
- **WHEN** an installation is deleted
- **THEN** its links are answered with `404` and are removed from the stored links

### Requirement: Stored links
Links SHALL be stored in `shares.json` in the data directory, readable only by the user of the service, and SHALL survive a restart. Tokens SHALL NOT appear in a log. An unreadable `shares.json` SHALL stop the start with a message and SHALL NOT be overwritten.

#### Scenario: Restart
- **WHEN** the hub restarts
- **THEN** a link that has not expired still works
