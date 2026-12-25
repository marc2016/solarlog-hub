# plant-map Specification

## Purpose

How the roof of a plant is shown from above, and how its location is found.

## ADDED Requirements

### Requirement: Map on the installation page
For an installation with a location, its page SHALL show a map centred on that location with a marker. In a German federal state with a known open image service, the map SHALL show the aerial images of that state, otherwise OpenStreetMap. The user SHALL be able to switch between aerial image and map. The map SHALL name the sources of what it shows.

#### Scenario: Plant in North Rhine-Westphalia
- **WHEN** the page of a plant in North Rhine-Westphalia opens
- **THEN** the map shows the roof in the images of Geobasis NRW and names this source

#### Scenario: Plant abroad
- **WHEN** the plant is in Austria
- **THEN** the map shows OpenStreetMap and says that there is no aerial image for this place

#### Scenario: Image service not available
- **WHEN** the image service does not answer
- **THEN** the page says so, the map shows OpenStreetMap, and the rest of the page works

### Requirement: Setting the location on the map
Users with write access SHALL be able to choose a location by picking a search hit or by clicking on the map, and to store or discard it. Nothing SHALL be stored before they confirm. Without a stored location the page SHALL offer this at once.

#### Scenario: Search and refine
- **WHEN** the user searches an address, picks a hit, clicks on the roof next to it and confirms
- **THEN** the clicked location is stored and the weather of this location appears

#### Scenario: Discard
- **WHEN** the user picks a hit and cancels
- **THEN** the map returns to the stored location

#### Scenario: Reader
- **WHEN** a user without write access opens the page
- **THEN** the map offers no change, and without a location there is no map

### Requirement: Place search
`GET /api/places?q=` SHALL return up to five places with name, latitude, longitude and region (ISO 3166-2, `null` when unknown) from Nominatim. `GET /api/places/region?latitude=&longitude=` SHALL return the region of a location.

#### Scenario: Nothing found
- **WHEN** no place matches
- **THEN** the list is empty and the page says so

#### Scenario: Service not available
- **WHEN** Nominatim does not answer
- **THEN** the response is `502` with a message that names the service

### Requirement: Restraint with the place search
The hub SHALL send at most one request per second to Nominatim, SHALL NOT search while the user types, and SHALL cache answers for at least a day.

#### Scenario: Same search again
- **WHEN** the same address is searched twice within an hour
- **THEN** Nominatim is asked once
