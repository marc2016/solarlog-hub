# Proposal

## Why

Issue #2. The exporter can write to exactly one InfluxDB 2, and its settings, queries and forms are spread over the whole code. Writing to other databases should become possible.

## What Changes

- A list of databases replaces the single InfluxDB connection
- Each database type is one driver that describes its settings and implements test, write and read
- InfluxDB 2 is the first driver, with an unchanged point format
- Every enabled database gets all data, resumes on its own and can fail on its own

## Capabilities

### New Capabilities
- `databases`: list of databases, driver contract, API, import into several databases
- `influxdb-export`: the InfluxDB 2 driver and its schema

### Modified Capabilities

- `web-ui`: database page and result per database

## Impact

`config.json` moves to version 2. The API route `/api/influx` of the exporter becomes `/api/databases`.
