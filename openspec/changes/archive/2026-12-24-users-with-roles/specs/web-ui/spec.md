## MODIFIED Requirements

### Requirement: Login page
The UI SHALL show a form for user name and password until the user is logged in. It SHALL say that `ADMIN_PASSWORD` belongs to the user `admin`. It SHALL show an error for a wrong user name or password and a waiting hint on `429`. It SHALL offer logout on every page.

#### Scenario: Wrong password
- **WHEN** the user submits a wrong password
- **THEN** the form shows "Benutzername oder Passwort falsch" and stays on the login page

## ADDED Requirements

### Requirement: Users page
The UI SHALL have a page for users with write access that lists all users with their role and lets them add, change and delete users. A deletion SHALL be confirmed first. `admin` SHALL be listed with a note that its password comes from `ADMIN_PASSWORD`.

#### Scenario: Add a reader
- **WHEN** the user enters a name and a password and saves with "Lesen"
- **THEN** the list shows the new user with that role

### Requirement: Read-only view
For a user with the role `read` the UI SHALL show the same pages without anything that changes the hub: no buttons to add, edit, import or test, no settings of the recipients and no users page. A direct link to a form SHALL explain that write access is missing.

#### Scenario: Reader opens a plant
- **WHEN** a user with `read` opens the page of an installation
- **THEN** values and charts are shown, and neither "Jetzt importieren" nor "Bearbeiten"
