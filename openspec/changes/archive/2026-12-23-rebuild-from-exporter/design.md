# Design

## Context

solarlog-exporter 2 already is a tested Node.js server. Its parser matches the original Python version point by point.

## Goals / Non-Goals

**Goals:** same behaviour and same points as the exporter, clean module borders, room for more sources and databases.

**Non-Goals:** new measurements, several users, sources without FTP (issue #7), comparisons (issue #8).

## Decisions

- **Carry the parser over instead of rewriting it.** A rewrite would risk differences in stored data for no gain.
- **Module borders:** `parse/` and `model.ts` know nothing about where data comes from or goes to. `source/` reads files, `database/` stores points, `import/` connects them.
- **History day files are read first.** The exporter read them last, so a first import that broke off lost the daily yields before the break: the next run started at the last stored minute record.

## Risks / Trade-offs

- Status and sessions live in memory and are lost on restart. After a restart every installation imports at once, so the status is back within seconds.
