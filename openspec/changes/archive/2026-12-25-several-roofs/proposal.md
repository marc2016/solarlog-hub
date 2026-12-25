# Proposal

## Why

Issue #45. A plant has one tilt and one azimuth. For east-west roofs and plants on several roofs, the forecast and the expected yield are therefore wrong.

## What Changes

- A plant can have several roofs, each with its own power, tilt and azimuth
- Forecast, expected yield, long-term average and the warning about a low yield cover all roofs by their power
- The form adds and removes roofs; a plant with one roof looks as before
- `config.json` version 8 with an automatic upgrade that keeps all values

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `installation-config`: several roofs per plant
- `weather`: forecast over all roofs
- `reference-comparison`: expected yield over all roofs
- `web-ui`: roofs in the form, forecast for plants with several roofs

## Impact

`src/config/plant.ts`, `src/reference.ts`, `src/weather.ts`, `web/src/components/PlantFields.tsx`. One request per roof instead of one per plant to Open-Meteo and PVGIS.
