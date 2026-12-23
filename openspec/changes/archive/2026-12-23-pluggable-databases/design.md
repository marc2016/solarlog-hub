# Design

## Context

The exporter touched InfluxDB in the config schema, the API, the import, the live queries and the UI.

## Goals / Non-Goals

**Goals:** a new database type needs one new folder in `src/database/` and one line in the registry.

**Non-Goals:** a second real driver, choosing databases per installation, copying data between databases.

## Decisions

- **Driver contract** (`src/database/types.ts`): a driver has `type`, `label`, `fields`, `test()` and `open()`. An open database has `lastRecord()`, `write()`, `latest()`, `power()`, `dailyYield()` and `close()`. Reads return plain rows; sums, sorting, day bounds and caching happen once, outside the drivers.
- **Settings are strings described by fields.** Validation, secrets and the form follow from the description. Kinds: `text`, `url`, `secret`.
- **A list instead of one selectable database.** The file format is the part that is expensive to change later, and a list also allows a second database next to InfluxDB.
- **One pass over the source per import.** Files are read once from the oldest last record on. Each database gets only the points from its own last stored day on.
- **Points are written in time order.** A failed write can then only leave a gap within the last stored day, which the next import reads again.
- **Live values come from the first enabled database.** Merging reads would add nothing, since all databases hold the same data.

## Risks / Trade-offs

- An empty database added later makes one import read all files again. This happens once.
- The contract is proven by InfluxDB and an in-memory driver in the tests. A real second database may still ask for small changes, such as a new kind of field.
