import { DateTime } from "luxon";
import type { DatabaseConfig } from "./config/schema.ts";
import { computeCoverage, type Coverage } from "./coverage.ts";
import { getDriver } from "./database/registry.ts";
import type { Database, InverterKey, StringKey, ValueRow } from "./database/types.ts";

export interface LiveInverter extends InverterKey {
  time: string;
  pac: number;
  eday: number;
  temperature: number;
}
export interface LiveValues {
  dataTime: string | null;
  /** Newest stored minute record, however old; null when nothing is stored. */
  lastRecordAt: string | null;
  totalPac: number;
  totalEday: number;
  inverters: LiveInverter[];
}
export interface Series extends InverterKey {
  points: [string, number][];
}
export interface PowerCurve {
  date: string;
  series: Series[];
}
export interface StringSeries extends StringKey {
  /** Time, power in W and voltage in V. */
  points: [string, number, number][];
}
export interface StringCurves {
  date: string;
  series: StringSeries[];
}
/** Mean power per day: yyyy-MM-dd and W. */
export interface StringDays extends StringKey {
  points: [string, number][];
}
export interface DailyYield {
  days: number;
  total: [string, number][];
  series: Series[];
}

const byKey = (a: InverterKey, b: InverterKey) =>
  a.group.localeCompare(b.group) || a.inverter.localeCompare(b.inverter);
const utcIso = (t: DateTime) => t.toUTC().toISO()!;

/** The database live values are read from. */
export const liveDatabase = (databases: DatabaseConfig[]): DatabaseConfig | undefined =>
  databases.find((d) => d.enabled);

/** Read-only queries for the web UI (specs/live-data), cached for 60 s. */
export class LiveData {
  private readonly cache = new Map<string, { expires: number; value: Promise<unknown>; system: string }>();

  constructor(
    private readonly zone: string,
    private readonly cacheMs = 60_000,
    private readonly now: () => DateTime = () => DateTime.now(),
  ) {}

  /** Drops cached answers for one installation, e.g. after an import wrote new data. */
  invalidate(system: string): void {
    for (const [k, v] of this.cache) if (v.system === system) this.cache.delete(k);
  }

  private cached<T>(key: string, system: string, load: () => Promise<T>): Promise<T> {
    const t = Date.now();
    const hit = this.cache.get(key);
    if (hit && hit.expires > t) return hit.value as Promise<T>;
    const value = load();
    this.cache.set(key, { expires: t + this.cacheMs, value, system });
    value.catch(() => this.cache.delete(key)); // do not cache failures
    if (this.cache.size > 500) for (const [k, v] of this.cache) if (v.expires <= t) this.cache.delete(k);
    return value;
  }

  /** Opens the database only when the answer is not cached. */
  private query<T>(
    database: DatabaseConfig,
    key: string,
    system: string,
    load: (db: Database) => Promise<T>,
  ): Promise<T> {
    const source = JSON.stringify([database.id, database.settings]);
    return this.cached(`${source}|${key}|${system}`, system, async () => {
      const db = getDriver(database.type).open(database.settings);
      try {
        return await load(db);
      } finally {
        await db.close().catch(() => undefined);
      }
    });
  }

  live(database: DatabaseConfig, system: string): Promise<LiveValues> {
    return this.query(database, "live", system, async (db) => {
      const rows = await db.latest(system, this.now().minus({ hours: 24 }));
      const inverters = rows.map((r) => ({ ...r, time: utcIso(r.time) })).sort(byKey);
      const dataTime = inverters.reduce<string | null>(
        (max, i) => (max === null || i.time > max ? i.time : max),
        null,
      );
      const last = dataTime === null ? await db.lastRecord(system) : null;
      return {
        dataTime,
        lastRecordAt: dataTime ?? (last && utcIso(last)),
        totalPac: inverters.reduce((s, i) => s + i.pac, 0),
        totalEday: inverters.reduce((s, i) => s + i.eday, 0),
        inverters,
      };
    });
  }

  /** Time of the newest stored record, or null when there is none. */
  lastRecord(database: DatabaseConfig, system: string): Promise<DateTime | null> {
    return this.query(database, "last", system, (db) => db.lastRecord(system));
  }

  /** Local day bounds; `date` is yyyy-MM-dd or undefined for today. Returns null for an invalid date. */
  dayBounds(date: string | undefined): { date: string; start: DateTime; stop: DateTime } | null {
    const day =
      date === undefined
        ? this.now().setZone(this.zone).startOf("day")
        : DateTime.fromFormat(date, "yyyy-MM-dd", { zone: this.zone });
    if (!day.isValid) return null;
    const start = day.startOf("day");
    return { date: start.toISODate()!, start, stop: start.plus({ days: 1 }).startOf("day") };
  }

  power(database: DatabaseConfig, system: string, date: string | undefined): Promise<PowerCurve> | null {
    const bounds = this.dayBounds(date);
    if (!bounds) return null;
    return this.query(database, `power|${bounds.date}`, system, async (db) => ({
      date: bounds.date,
      series: groupSeries(await db.power(system, bounds.start, bounds.stop), utcIso),
    }));
  }

  strings(database: DatabaseConfig, system: string, date: string | undefined): Promise<StringCurves> | null {
    const bounds = this.dayBounds(date);
    if (!bounds) return null;
    return this.query(database, `strings|${bounds.date}`, system, async (db) => ({
      date: bounds.date,
      series: groupStrings(
        await db.strings(system, bounds.start, bounds.stop),
        (r): [string, number, number] => [utcIso(r.time), r.pdc, r.udc],
      ),
    }));
  }

  /** Mean power per string and local day in the `days` days before `end` (midnight in the time zone). */
  stringDays(database: DatabaseConfig, system: string, end: DateTime, days: number): Promise<StringDays[]> {
    const start = end.minus({ days });
    return this.query(database, `stringDays|${end.toISODate()}|${days}`, system, async (db) =>
      groupStrings(await db.dailyStringPower(system, start, end), (r): [string, number] => [
        // The windows shift by an hour with daylight saving time; their middle is always in the day.
        r.time.plus({ hours: 12 }).setZone(this.zone).toISODate()!,
        r.value,
      ]),
    );
  }

  yield(database: DatabaseConfig, system: string, days: number): Promise<DailyYield> {
    const today = this.now().setZone(this.zone).startOf("day");
    return this.dailyYields(database, system, days, today.minus({ days: days - 1 }));
  }

  /** Every stored daily yield, summed over the inverters. */
  async allYields(database: DatabaseConfig, system: string): Promise<[string, number][]> {
    return (await this.allInverterYields(database, system)).total;
  }

  /** Every stored daily yield, summed and per inverter. */
  allInverterYields(database: DatabaseConfig, system: string): Promise<DailyYield> {
    const start = DateTime.fromISO("2000-01-01", { zone: this.zone });
    return this.dailyYields(database, system, 0, start);
  }

  /** First and last record and the gaps in between. */
  async coverage(database: DatabaseConfig, system: string): Promise<Coverage> {
    const today = this.dayBounds(undefined)!.date;
    const [yields, records] = await Promise.all([
      this.allYields(database, system),
      this.query(database, "records", system, async (db) => {
        const [firstRecord, lastRecord, hours] = await Promise.all([
          db.firstRecord(system),
          db.lastRecord(system),
          db.recordedHours(system),
        ]);
        return { firstRecord, lastRecord, hours };
      }),
    ]);
    return computeCoverage({ ...records, yieldDays: yields.map(([day]) => day) }, today, this.zone);
  }

  private dailyYields(
    database: DatabaseConfig,
    system: string,
    days: number,
    start: DateTime,
  ): Promise<DailyYield> {
    return this.query(database, `yield|${start.toISODate()}`, system, async (db) => {
      const series = groupSeries(await db.dailyYield(system, start), (t) =>
        t.setZone(this.zone).toISODate()!,
      );
      const totals = new Map<string, number>();
      for (const s of series) for (const [d, v] of s.points) totals.set(d, (totals.get(d) ?? 0) + v);
      const total = [...totals.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
      return { days, total, series };
    });
  }
}

function groupStrings<R extends StringKey, P extends [string, ...unknown[]]>(
  rows: R[],
  point: (row: R) => P,
): (StringKey & { points: P[] })[] {
  const map = new Map<string, StringKey & { points: P[] }>();
  for (const row of rows) {
    const { inverter, group, string } = row;
    const k = JSON.stringify([group, inverter, string]);
    const s = map.get(k) ?? { inverter, group, string, points: [] };
    s.points.push(point(row));
    map.set(k, s);
  }
  for (const s of map.values()) s.points.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return [...map.values()].sort(
    (a, b) => byKey(a, b) || a.string.localeCompare(b.string, "de", { numeric: true }),
  );
}

function groupSeries(rows: ValueRow[], label: (t: DateTime) => string): Series[] {
  const map = new Map<string, Series>();
  for (const { inverter, group, time, value } of rows) {
    const k = JSON.stringify([group, inverter]);
    const s = map.get(k) ?? { inverter, group, points: [] };
    s.points.push([label(time), value]);
    map.set(k, s);
  }
  for (const s of map.values()) s.points.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return [...map.values()].sort(byKey);
}
