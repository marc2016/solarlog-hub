## ADDED Requirements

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
