# web-ui Specification

## ADDED Requirements

### Requirement: Quick search
The header SHALL offer a search for installations on every page. It SHALL open with a click, with Ctrl+K or Cmd+K, and with `/` outside of input fields. The arrow keys SHALL move the selection, and Enter or a click SHALL open the page of the installation. The search SHALL close on Escape, on a click outside and when an installation is opened.

#### Scenario: Find a plant by a few letters
- **WHEN** the user presses `/` on any page, types `sch` and presses Enter
- **THEN** the page of `Scheune` opens and the search closes

#### Scenario: Slash in a field
- **WHEN** the user types `/` into the directory field of the installation form
- **THEN** the character is entered and the search stays closed

### Requirement: Quick search results
The search SHALL list all installations at first and, while the user types, only those whose name contains every typed word, regardless of case and of the spelling of umlauts. Names that begin with the typed text SHALL come first. Observed installations SHALL be marked. Without a match the search SHALL say so, and when the installations cannot be loaded it SHALL show the error.

#### Scenario: Umlauts
- **WHEN** the user types `mueller` or `muller`
- **THEN** the installation `Müller` is listed

#### Scenario: No match
- **WHEN** no name contains the typed text
- **THEN** the search says that no installation was found

## MODIFIED Requirements

### Requirement: Phone layout
On a screen 360 px wide the navigation SHALL be fully readable and no page SHALL scroll sideways.

#### Scenario: Navigation on a phone
- **WHEN** the user opens an installation on a screen 360 px wide
- **THEN** all navigation entries, the search, the bell and the logout button are fully visible
