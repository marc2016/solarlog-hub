# web-ui Specification

## ADDED Requirements

### Requirement: Warning bell
The header SHALL show a bell on every page. With current warnings it SHALL show their number. A click SHALL open a list with the installation, text and start of each warning, where the installation links to its page. Without warnings the list SHALL say so. The list SHALL close on Escape, on a click outside and when a link in it is followed. When the warnings cannot be loaded, the list SHALL show the error.

#### Scenario: Four warnings
- **WHEN** four warnings are active and the user opens any page
- **THEN** the bell shows 4, and a click lists all four

#### Scenario: Go to the plant
- **WHEN** the user follows the link of `Dach` in the list
- **THEN** the page of `Dach` opens and the list closes

#### Scenario: Nothing wrong
- **WHEN** no warning is active
- **THEN** the bell shows no number, and the list says that there are no warnings

## MODIFIED Requirements

### Requirement: Warnings next to the plants
The installation page SHALL show the current warnings of its installation. Without warnings, nothing SHALL be shown there. The overview SHALL NOT list warnings, so that it starts with the plants.

#### Scenario: Failed inverter
- **WHEN** a warning for `WR 1` of `Dach` is active
- **THEN** the page of `Dach` shows it, and the overview shows it only in the bell

### Requirement: Phone layout
On a screen 360 px wide the navigation SHALL be fully readable and no page SHALL scroll sideways.

#### Scenario: Navigation on a phone
- **WHEN** the user opens an installation on a screen 360 px wide
- **THEN** all navigation entries, the bell and the logout button are fully visible
