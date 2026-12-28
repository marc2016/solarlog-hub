import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import { registerDriver } from "../src/database/registry.ts";
import type { Database, StringValueRow, ValueRow } from "../src/database/types.ts";
import type { PointData } from "../src/model.ts";

/**
 * A second database type that keeps points in memory. It proves that a driver needs
 * nothing but the contract in src/database/types.ts.
 */
export class MemoryDatabase implements Database {
  readonly points = new Map<string, PointData>();
  /** Called before every write; may throw to simulate a failure. */
  beforeWrite: (points: PointData[]) => void = () => {};
  writes = 0;
  queries = 0;
  closed = 0;

  private rows(measurement: string, system: string): PointData[] {
    this.queries++;
    return [...this.points.values()]
      .filter((p) => p.measurement === measurement && p.tags.system === system)
      .sort((a, b) => (a.time < b.time ? -1 : 1));
  }

  async lastRecord(system: string): Promise<DateTime | null> {
    const last = this.rows("solarlog_min", system).at(-1);
    return last ? DateTime.fromISO(last.time, { zone: "utc" }) : null;
  }

  async firstRecord(system: string): Promise<DateTime | null> {
    const [first] = this.rows("solarlog_min", system);
    return first ? DateTime.fromISO(first.time, { zone: "utc" }) : null;
  }

  async recordedHours(system: string): Promise<DateTime[]> {
    const hours = new Set(this.rows("solarlog_min", system).map((p) => p.time.slice(0, 13)));
    return [...hours].map((h) => DateTime.fromISO(`${h}:00:00Z`, { zone: "utc" }));
  }

  async write(points: PointData[]): Promise<void> {
    this.beforeWrite(points);
    this.writes++;
    for (const p of points) this.points.set(JSON.stringify([p.measurement, p.tags, p.time]), p);
  }

  async latest(system: string, since: DateTime) {
    const newest = new Map(
      this.rows("solarlog_min", system).map((p) => [`${p.tags.group}|${p.tags.inverter}`, p]),
    );
    return [...newest.values()]
      .map((p) => ({
        inverter: p.tags.inverter!,
        group: p.tags.group!,
        time: DateTime.fromISO(p.time, { zone: "utc" }),
        pac: p.fields.Pac!.value,
        eday: p.fields.Eday!.value,
        temperature: p.fields.temperature!.value,
      }))
      .filter((r) => r.time >= since);
  }

  private values(measurement: string, system: string, field: string): ValueRow[] {
    return this.rows(measurement, system).map((p) => ({
      inverter: p.tags.inverter!,
      group: p.tags.group!,
      time: DateTime.fromISO(p.time, { zone: "utc" }),
      value: p.fields[field]!.value,
    }));
  }

  async power(system: string, start: DateTime, stop: DateTime) {
    return this.values("solarlog_min", system, "Pac").filter((r) => r.time >= start && r.time < stop);
  }

  private stringRows(system: string, start: DateTime, stop: DateTime) {
    return this.rows("solarlog_min_strings", system)
      .map((p) => ({
        inverter: p.tags.inverter!,
        group: p.tags.group!,
        string: p.tags.string!,
        time: DateTime.fromISO(p.time, { zone: "utc" }),
        pdc: p.fields.Pdc!.value,
        udc: p.fields.Udc!.value,
      }))
      .filter((r) => r.time >= start && r.time < stop);
  }

  async strings(system: string, start: DateTime, stop: DateTime) {
    return this.stringRows(system, start, stop);
  }

  async dailyStringPower(system: string, start: DateTime, stop: DateTime) {
    const windows = new Map<string, StringValueRow & { sum: number; count: number }>();
    for (const { pdc, udc: _, time, ...key } of this.stringRows(system, start, stop)) {
      const window = start.plus({ hours: 24 * Math.floor(time.diff(start).as("hours") / 24) });
      const id = JSON.stringify([key, window.toMillis()]);
      const w = windows.get(id) ?? { ...key, time: window, value: 0, sum: 0, count: 0 };
      w.sum += pdc;
      w.value = w.sum / ++w.count;
      windows.set(id, w);
    }
    return [...windows.values()].map(({ sum: _sum, count: _count, ...row }) => row);
  }

  async dailyYield(system: string, start: DateTime) {
    return this.values("solarlog_day", system, "Eday").filter((r) => r.time >= start);
  }

  async close(): Promise<void> {
    this.closed++;
  }
}

const stores = new Map<string, MemoryDatabase>();

/** The database behind the setting `file`. */
export function memory(file: string): MemoryDatabase {
  const db = stores.get(file) ?? new MemoryDatabase();
  stores.set(file, db);
  return db;
}

registerDriver({
  type: "memory",
  label: "Speicher",
  fields: [
    { key: "file", label: "Datei", kind: "text", required: true },
    { key: "key", label: "Schlüssel", kind: "secret", required: false },
  ],
  test: async (settings) =>
    settings.key === "falsch" ? { ok: false, error: "Schlüssel falsch" } : { ok: true, message: "Verbunden" },
  open: (settings) => memory(settings.file!),
});

/** Config of a fresh in-memory database, with the store behind it. */
export function memoryConfig(name: string, extra: { enabled?: boolean } = {}) {
  const file = randomUUID();
  return {
    db: memory(file),
    config: { id: name, type: "memory", name, enabled: true, settings: { file, key: "" }, ...extra },
  };
}
