import { DateTime } from "luxon";

/**
 * Solar-Log timestamps are local wall-clock times without offset. They are
 * interpreted in the configured time zone. Luxon resolves the autumn DST overlap
 * to standard time and shifts times in the spring gap forward - both match the
 * instants pytz.localize() produced in the Python exporter.
 */
export function parseRecordTime(text: string, zone: string): DateTime | null {
  const dt = DateTime.fromFormat(text.trim(), "dd.MM.yy HH:mm:ss", { zone });
  return dt.isValid ? dt : null;
}

/** Parses a `DD.MM.YY` day as local midnight in `zone`. */
export function parseRecordDate(text: string, zone: string): DateTime | null {
  const dt = DateTime.fromFormat(text.trim(), "dd.MM.yy", { zone });
  return dt.isValid ? dt : null;
}

/** The ISO calendar date (yyyy-MM-dd) of an instant in `zone`. */
export function localDay(dt: DateTime, zone: string): string {
  return dt.setZone(zone).toISODate()!;
}

/** UTC timestamp in the format the Python exporter wrote, e.g. 2021-03-01T22:55:00Z. */
export function toInfluxTime(dt: DateTime): string {
  return dt.toUTC().toFormat("yyyy-MM-dd'T'HH:mm:ss'Z'");
}
