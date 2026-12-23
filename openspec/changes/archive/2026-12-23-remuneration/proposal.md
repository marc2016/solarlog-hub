# Proposal

## Why

Issue #9. Besides kilowatt-hours, the user wants to see what a plant earns. This must stay optional.

## What Changes

- Each installation can have plant facts: feed-in tariff, purchase cost, share of self-consumption, electricity price, installed power and commissioning date. All are optional.
- With a tariff, the installation page shows the revenue of today, this month, this year and in total, and with the cost also the payback.
- `config.json` version 3 with an automatic upgrade from version 2

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `installation-config`: plant facts
- `live-data`: revenue
- `web-ui`: form section and revenue section
- `upgrade`: upgrades between hub versions

## Impact

`src/config/plant.ts`, `src/revenue.ts`, `GET /api/installations/:id/revenue`, `web/src/components/{PlantFields,RevenueSection}.tsx`.
