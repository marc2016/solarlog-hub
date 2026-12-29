## ADDED Requirements

### Requirement: Backups on the installation page
The installation page SHALL show users with `write` the backups of an installation with source `ftp` or `local` with date, content, name and size, each with a button to download it. It SHALL show the newest five and the others on request. It SHALL say when there are none and SHALL show why a list or a download failed. The list SHALL be loaded once per visit.

#### Scenario: Download
- **WHEN** the user clicks the button of `config_1a2b.dat`
- **THEN** the browser saves the file under that name

#### Scenario: Reader
- **WHEN** a user with `read` opens the page
- **THEN** the section is missing and nothing is loaded for it
