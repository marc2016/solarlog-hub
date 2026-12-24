# Proposal

## Why

Issue #8. A yield alone does not tell whether a plant works well. The user wants to compare it with reference plants, preferably through an API.

## What Changes

- Plants with a known power are compared in kWh per kWp and day, including observed ones (#7)
- With location, tilt and azimuth, the page also shows the expected yield from satellite irradiance (Open-Meteo) and the long-term monthly average (PVGIS)
- `config.json` version 5 with an automatic upgrade

## Capabilities

### New Capabilities

- `reference-comparison`: expected yields and comparison between plants

### Modified Capabilities

- `installation-config`: site of a plant
- `web-ui`: comparison section

## Impact

`src/reference.ts`, `src/comparison.ts`, `GET /api/installations/:id/comparison`, `web/src/components/ComparisonSection.tsx`. New outgoing connections to `satellite-api.open-meteo.com` and `re.jrc.ec.europa.eu`, only for plants with a site.
