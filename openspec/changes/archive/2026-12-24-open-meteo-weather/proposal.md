# Proposal

## Why

Issue #38. Six open-meteo-exporter containers run next to the hub and write cloud cover and radiation to InfluxDB. The hub can do this itself, show the weather next to the day curve, and forecast the yield.

## What Changes

- The hub fetches cloud cover and radiation from Open-Meteo for plants with a location, writes them hourly in the format of the exporters and shows them below the power curve
- With power, tilt and azimuth as well, it forecasts the yield of today and tomorrow and draws the expected power into today's curve
- A location is accepted without tilt, azimuth and power
- `install.sh` moves the settings of open-meteo-exporter services into the hub and switches these services off, also after an earlier switch
- `config.json` version 7 with an automatic upgrade

## Capabilities

### New Capabilities

- `weather`: weather of a plant, its storage, and the yield forecast

### Modified Capabilities

- `installation-config`: location without angles, names of the stored weather
- `web-ui`: weather and forecast on the installation page
- `install-script`: weather exporters move into the hub
- `reference-comparison`: the restraint covers plants without tilt and azimuth

## Impact

`src/publicService.ts`, `src/weather.ts`, `src/weatherRecorder.ts`, `src/config/weather.ts`, `GET /api/installations/:id/weather` and `/forecast`, `web/src/components/WeatherCharts.tsx`, `install.sh`. New outgoing connections to `api.open-meteo.com` and `archive-api.open-meteo.com`, only for plants with a location.
