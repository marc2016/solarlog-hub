## ADDED Requirements

### Requirement: Limited connections per FTP server
Imports SHALL hold at most 3 connections to the same FTP server at a time. Installations SHALL count as using the same server when their hosts resolve to the same addresses and their ports are equal, whatever their users and host names. Further imports from that server SHALL wait until a connection is closed, in order of arrival. Imports from other servers SHALL NOT wait for them. A shutdown SHALL end the waiting. The connection test SHALL NOT wait.

#### Scenario: Many installations on one server
- **GIVEN** 11 installations on an FTP server that allows 10 connections per host
- **WHEN** the service starts and imports all of them
- **THEN** never more than 3 are connected at a time and all 11 imports succeed

#### Scenario: One server, several users and names
- **GIVEN** installations with different FTP users, some with the server's name and some with its IP address
- **WHEN** they are imported
- **THEN** they share the limit of 3 connections

#### Scenario: Another server
- **WHEN** 3 imports from `ftp.example.com` are running and an import from `10.0.0.5` starts
- **THEN** it connects at once

### Requirement: Retry when the FTP server is full
When an FTP server refuses an import's connection with a 421 or 530 reply about too many connections, the import SHALL try again up to 4 times, 60 s apart, and log a warning each time. After that it SHALL fail with the server's message. Any other refusal, such as a wrong password, SHALL fail the import at once.

#### Scenario: Server full for a moment
- **WHEN** the server answers "530 Sorry, the maximum number of connections (10) for your host are already connected." and has room a minute later
- **THEN** the import succeeds with the second try

#### Scenario: Wrong password
- **WHEN** the server answers "530 Login incorrect."
- **THEN** the import fails at once with that message

### Requirement: Log out from the FTP server
The service SHALL send `QUIT` before it closes an FTP connection, and SHALL close it after 2 s even without an answer.

#### Scenario: Import finished
- **WHEN** an import has read its last file
- **THEN** the server receives `QUIT` and the connection is closed
