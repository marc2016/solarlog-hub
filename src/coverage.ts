import { DateTime } from "luxon";
import type { Database } from "./database/types.ts";
import { localDay } from "./parse/time.ts";

/** Shorter interruptions are not reported (specs/live-data). */
const MIN_INTERRUPTION_HOURS = 2;
const HOUR = 3_600_000;

export interface DayCounts {
  days: number;
  /** Days with minute records, including the interrupted ones. */
  recorded: number;
  interrupted: number;
  /** Days with a daily yield but no minute records. */
  yieldOnly: number;
  missing: number;
}

/** First and last day, yyyy-MM-dd. */
export interface DaySpan {
  from: string;
  to: string;
}

export interface CoverageRange extends DaySpan {
  days: number;
  kind: "missing" | "yieldOnly";
}

/** What is stored for an installation. Days run from the first stored one to yesterday. */
export interface Coverage {
  firstRecord: string | null;
  lastRecord: string | null;
  firstYield: string | null;
  /** First day with any data, null without data. */
  since: string | null;
  total: DayCounts;
  /** yyyy-MM, oldest first. */
  months: ({ month: string } & DayCounts)[];
  /** Newest first. */
  gaps: CoverageRange[];
  /** Times without records within a day, to the full hour, newest first. */
  interruptions: { from: string; to: string }[];
}

export interface StoredData {
  firstRecord: DateTime | null;
  lastRecord: DateTime | null;
  /** Starts of the UTC hours that hold minute records, in any order. */
  hours: DateTime[];
  /** Days with a daily yield, yyyy-MM-dd, oldest first. */
  yieldDays: string[];
}

/** Reads what `computeCoverage` needs. */
export async function readStoredData(db: Database, system: string, zone: string): Promise<StoredData> {
  const [firstRecord, lastRecord, hours, yields] = await Promise.all([
    db.firstRecord(system),
    db.lastRecord(system),
    db.recordedHours(system),
    db.dailyYield(system, DateTime.fromISO("2000-01-01", { zone })),
  ]);
  const yieldDays = [...new Set(yields.map((y) => localDay(y.time, zone)))].sort();
  return { firstRecord, lastRecord, hours, yieldDays };
}

/** The days on which something is missing: gaps and days with interruptions. */
export function gapSpans(coverage: Coverage, zone: string): DaySpan[] {
  const interrupted = coverage.interruptions.map(({ from }) => {
    const day = localDay(DateTime.fromISO(from), zone);
    return { from: day, to: day };
  });
  return [...coverage.gaps, ...interrupted];
}

const noDays = (): DayCounts => ({ days: 0, recorded: 0, interrupted: 0, yieldOnly: 0, missing: 0 });
const iso = (t: DateTime | null) => t?.toUTC().toISO() ?? null;

/** Finds the gaps in the stored data. `today` (yyyy-MM-dd in `zone`) is not judged, it is not over. */
export function computeCoverage(data: StoredData, today: string, zone: string): Coverage {
  const hoursByDay = new Map<string, number[]>();
  for (const hour of data.hours) {
    const day = hour.setZone(zone).toISODate()!;
    const hours = hoursByDay.get(day);
    if (hours) hours.push(hour.toMillis());
    else hoursByDay.set(day, [hour.toMillis()]);
  }
  const yieldDays = new Set(data.yieldDays);
  const firstYield = data.yieldDays[0] ?? null;
  const firstDay = data.firstRecord?.setZone(zone).toISODate() ?? null;
  const since =
    firstYield && firstDay ? (firstYield < firstDay ? firstYield : firstDay) : (firstYield ?? firstDay);

  const total = noDays();
  const months: Coverage["months"] = [];
  const gaps: CoverageRange[] = [];
  const interruptions: Coverage["interruptions"] = [];
  let open: CoverageRange | undefined;

  // Days are counted in UTC: only their dates matter, and none is skipped at a clock change.
  let date = DateTime.fromISO(since ?? today, { zone: "utc" });
  for (let day = date.toISODate()!; day < today; date = date.plus({ days: 1 }), day = date.toISODate()!) {
    const month = day.slice(0, 7);
    if (months.at(-1)?.month !== month) months.push({ month, ...noDays() });
    const counts = [total, months.at(-1)!];
    const add = (key: keyof DayCounts) => counts.forEach((c) => c[key]++);
    add("days");

    const hours = hoursByDay.get(day);
    if (hours) {
      open = undefined;
      add("recorded");
      const found = interruptionsOf(hours);
      if (found.length > 0) add("interrupted");
      interruptions.push(...found);
      continue;
    }
    const kind = yieldDays.has(day) ? "yieldOnly" : "missing";
    add(kind);
    if (open?.kind === kind) {
      open.to = day;
      open.days++;
    } else {
      open = { from: day, to: day, days: 1, kind };
      gaps.push(open);
    }
  }
  return {
    firstRecord: iso(data.firstRecord),
    lastRecord: iso(data.lastRecord),
    firstYield,
    since,
    total,
    months,
    gaps: gaps.reverse(),
    interruptions: interruptions.reverse(),
  };
}

/** Times without records between the first and the last of the `hours` of one day. */
function interruptionsOf(hours: number[]): { from: string; to: string }[] {
  const sorted = [...hours].sort((a, b) => a - b);
  const found: { from: string; to: string }[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const from = sorted[i - 1]! + HOUR;
    const to = sorted[i]!;
    if (to - from >= MIN_INTERRUPTION_HOURS * HOUR)
      found.push({ from: new Date(from).toISOString(), to: new Date(to).toISOString() });
  }
  return found;
}
