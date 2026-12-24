# Design

## Decisions

- **The time comes from the database**, not from the last import. The import status is empty after a restart and when the source cannot be reached, which is when the time matters most.
- **The newest record is only looked up when there are no current values.** Otherwise it is `dataTime`, and no second query is needed.
