import type { DateTime } from "luxon";
import { MEASUREMENT_DAY, MEASUREMENT_MIN, MEASUREMENT_STRINGS } from "../../model.ts";

/** Escapes a value for use inside a Flux string literal. */
export function fluxString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\$\{/g, "\\${")}"`;
}

const from = (bucket: string, range: string, measurement: string, system: string) =>
  `from(bucket: ${fluxString(bucket)})
  |> range(${range})
  |> filter(fn: (r) => r._measurement == ${fluxString(measurement)} and r.system == ${fluxString(system)})`;

const utc = (t: DateTime) => t.toUTC().toISO()!;

const outermostRecordQuery = (bucket: string, system: string, end: "first" | "last") =>
  `${from(bucket, "start: 0", MEASUREMENT_MIN, system)}
  |> filter(fn: (r) => r._field == "Pac")
  |> ${end}()
  |> group()
  |> sort(columns: ["_time"], desc: ${end === "last"})
  |> limit(n: 1)
  |> keep(columns: ["_time"])`;

export const firstRecordQuery = (bucket: string, system: string) =>
  outermostRecordQuery(bucket, system, "first");
export const lastRecordQuery = (bucket: string, system: string) =>
  outermostRecordQuery(bucket, system, "last");

/** The storage engine counts per hour; `distinct` is much faster here than grouping by time. */
export const recordedHoursQuery = (bucket: string, system: string) =>
  `${from(bucket, "start: 0", MEASUREMENT_MIN, system)}
  |> filter(fn: (r) => r._field == "Pac")
  |> aggregateWindow(every: 1h, fn: count, createEmpty: false, timeSrc: "_start")
  |> group()
  |> distinct(column: "_time")
  |> keep(columns: ["_value"])`;

export const latestQuery = (bucket: string, system: string, since: DateTime) =>
  `${from(bucket, `start: ${utc(since)}`, MEASUREMENT_MIN, system)}
  |> filter(fn: (r) => r._field == "Pac" or r._field == "Eday" or r._field == "temperature")
  |> last()
  |> keep(columns: ["_time", "_field", "_value", "inverter", "group"])`;

export const powerQuery = (bucket: string, system: string, start: DateTime, stop: DateTime) =>
  `${from(bucket, `start: ${utc(start)}, stop: ${utc(stop)}`, MEASUREMENT_MIN, system)}
  |> filter(fn: (r) => r._field == "Pac")
  |> aggregateWindow(every: 10m, fn: mean, createEmpty: false, timeSrc: "_start")
  |> keep(columns: ["_time", "_value", "inverter", "group"])`;

const stringRange = (bucket: string, system: string, start: DateTime, stop: DateTime) =>
  from(bucket, `start: ${utc(start)}, stop: ${utc(stop)}`, MEASUREMENT_STRINGS, system);

export const stringsQuery = (bucket: string, system: string, start: DateTime, stop: DateTime) =>
  `${stringRange(bucket, system, start, stop)}
  |> filter(fn: (r) => r._field == "Pdc" or r._field == "Udc")
  |> aggregateWindow(every: 10m, fn: mean, createEmpty: false, timeSrc: "_start")
  |> keep(columns: ["_time", "_field", "_value", "inverter", "group", "string"])`;

/** Windows start at midnight UTC without the offset. */
export const dailyStringPowerQuery = (bucket: string, system: string, start: DateTime, stop: DateTime) =>
  `${stringRange(bucket, system, start, stop)}
  |> filter(fn: (r) => r._field == "Pdc")
  |> aggregateWindow(every: 1d, offset: ${(start.toMillis() / 60_000) % 1440}m, fn: mean, createEmpty: false, timeSrc: "_start")
  |> keep(columns: ["_time", "_value", "inverter", "group", "string"])`;

export const dailyYieldQuery = (bucket: string, system: string, start: DateTime) =>
  `${from(bucket, `start: ${utc(start)}`, MEASUREMENT_DAY, system)}
  |> filter(fn: (r) => r._field == "Eday")
  |> keep(columns: ["_time", "_value", "inverter", "group"])`;
