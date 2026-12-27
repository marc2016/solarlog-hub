## ADDED Requirements

### Requirement: Dialog for public links
The installation page SHALL offer users with `write` a dialog that creates public links and lists those of the installation. It SHALL say what visitors see. The form SHALL offer an optional name and an expiry: fixed periods, a date of choice or unlimited, with 30 days selected at first. Each link SHALL show its name and expiry and SHALL offer to copy it and to revoke it. Revoking SHALL be confirmed. Copying SHALL work without HTTPS too.

#### Scenario: Create and copy
- **WHEN** the user opens the dialog of `Dach`, enters the name `Oma`, creates the link and clicks "Kopieren"
- **THEN** the list shows `Oma` with a date 30 days ahead, and the full address of the public page is in the clipboard

#### Scenario: Reader
- **WHEN** a user with `read` opens the installation page
- **THEN** there is no button for the dialog

### Requirement: List of all public links
The users page SHALL list the public links of all installations with the installation, name and expiry, and SHALL let the user copy and revoke them. Expired links SHALL be marked.

#### Scenario: Oversight
- **WHEN** `Dach` and `Scheune` have one link each
- **THEN** the users page shows both with their installation

### Requirement: Public page
`/share/<token>` SHALL show the installation of the link without a login: name, current values, power curve with a choice of the day, daily yields, comparison of years and months, and values per inverter. It SHALL contain no navigation and no links to other pages of the hub. For a link that does not work it SHALL say that the link is not valid. Its response SHALL ask search engines not to list it.

#### Scenario: Visitor on a phone
- **WHEN** somebody without a user opens the link on a screen 360 px wide
- **THEN** the page shows the plant, asks for no login and does not scroll sideways

#### Scenario: Expired link
- **WHEN** somebody opens an expired link
- **THEN** the page says "Dieser Link ist nicht gültig"
