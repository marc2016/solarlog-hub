## ADDED Requirements

### Requirement: Dialog for public links
The installation page and the overview SHALL offer users with `write` a dialog that creates public links and lists them, on the installation page those of the installation and on the overview those for all installations. It SHALL say what visitors see.

#### Scenario: Reader
- **WHEN** a user with `read` opens the installation page or the overview
- **THEN** there is no button for the dialog

### Requirement: Creating and copying links
The form SHALL offer an optional name and an expiry: fixed periods, a date of choice or unlimited, with 30 days selected at first. Each link SHALL show its name and expiry and SHALL offer to copy it and to revoke it. Revoking SHALL be confirmed. Copying SHALL work without HTTPS too.

#### Scenario: Create and copy
- **WHEN** the user opens the dialog of `Dach`, enters the name `Oma`, creates the link and clicks "Kopieren"
- **THEN** the list shows `Oma` with a date 30 days ahead, and the full address of the public page is in the clipboard

### Requirement: List of all public links
The users page SHALL list all public links with the installation or "Alle Anlagen", name and expiry, and SHALL let the user copy and revoke them. Expired links SHALL be marked.

#### Scenario: Oversight
- **WHEN** `Dach` and `Scheune` have one link each
- **THEN** the users page shows both with their installation

### Requirement: Public overview
A link for all installations SHALL first show the total power and today's yield and a card per installation, which leads to the page of that installation.

#### Scenario: Link for all
- **WHEN** a visitor opens a link for all installations and follows `Scheune`
- **THEN** the values of `Scheune` are shown with a way back to all installations

### Requirement: Public page
`/share/<token>` SHALL show the installation of the link without a login: name, current values, power curve with a choice of the day, daily yields, comparison of years and months, and values per inverter. It SHALL contain no navigation and no links to other pages of the hub. For a link that does not work it SHALL say that the link is not valid. Its response SHALL ask search engines not to list it.

#### Scenario: Visitor on a phone
- **WHEN** somebody without a user opens the link on a screen 360 px wide
- **THEN** the page shows the plant, asks for no login and does not scroll sideways

#### Scenario: Expired link
- **WHEN** somebody opens an expired link
- **THEN** the page says "Dieser Link ist nicht gültig"
