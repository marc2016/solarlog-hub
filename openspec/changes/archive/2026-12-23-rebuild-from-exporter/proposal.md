# Proposal

## Why

Issue #1. solarlog-exporter grew out of a Python script and is tied to its name and to one InfluxDB. Solarlog Hub starts over in its own repository, so that more databases, more kinds of sources and comparisons can be added on a clean base.

## What Changes

- Server that polls each installation over FTP or from a local directory and imports its Solar-Log files
- Web interface (German) for installations, import status, live values and charts, behind an admin password
- Parser, point format and time handling are carried over unchanged and held in place by the golden tests

## Capabilities

### New Capabilities
- `installation-config`: stored installations, validation, configuration API and connection test
- `solarlog-data-source`: fetching export files over FTP or from a directory
- `solarlog-parsing`: turning the files into datapoints
- `import-scheduling`: polling, status, manual imports, health, logging, shutdown
- `admin-auth`: login and sessions
- `live-data`: current values and chart series
- `web-ui`: browser interface

### Modified Capabilities

None.

## Impact

New repository. Node.js 22, Fastify, React. solarlog-exporter stays as it is.
