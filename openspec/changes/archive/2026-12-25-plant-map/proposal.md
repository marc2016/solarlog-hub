# Proposal

## Why

Issue #46. The installation page should show the roof from above, and the location should be set there by searching for the address instead of typing coordinates into the form.

## What Changes

- The installation page shows a map with the free aerial images of the German state surveying offices, on top of OpenStreetMap
- Users with write access search for an address or click on the map and take over the location
- The hub searches addresses and finds the federal state of a location with Nominatim, the search of OpenStreetMap
- The location can be stored on its own, without sending the other plant facts

## Capabilities

### New Capabilities

- `plant-map`: map, aerial images and place search

### Modified Capabilities

- `installation-config`: storing only the location

## Impact

`src/places.ts`, `GET /api/places`, `GET /api/places/region`, `PUT /api/installations/:id/location`, `web/src/components/PlantMap.tsx`, `web/src/imagery.ts`. New dependency Leaflet in the web interface. New outgoing connections: the hub to `nominatim.openstreetmap.org`, the browser to `tile.openstreetmap.org` and the image service of the state. The format of `config.json` stays as it is.
