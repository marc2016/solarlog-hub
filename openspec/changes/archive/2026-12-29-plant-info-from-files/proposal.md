# Proposal

## Why

Issue #62. The Solar-Log files say how a plant is built: number and type of the modules, installed power, inverters with their strings, orientation and commissioning. The hub reads that file with every import and drops these facts.

## What Changes

- The hub takes the facts about the plant from `base_vars.js` with every import
- Where the number of modules is not written down, it is estimated from power and module type and marked as an estimate
- The installation page shows the facts
- Installed power and commissioning date can be taken over when the hub has none

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `solarlog-parsing`: facts about the plant from `base_vars.js`
- `installation-config`: API for these facts
- `web-ui`: facts on the installation page

## Impact

New `src/plantInfo.ts`, `src/http/routes/plantInfo.ts` and `web/src/components/PlantInfoSection.tsx`. No additional file is read, and neither stored data nor `config.json` changes.
