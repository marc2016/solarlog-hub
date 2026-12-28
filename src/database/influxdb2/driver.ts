import { InfluxDB, type QueryApi } from "@influxdata/influxdb-client";
import { DateTime } from "luxon";
import type { PointData } from "../../model.ts";
import type {
  Database,
  DatabaseDriver,
  DatabaseSettings,
  InverterKey,
  LatestRow,
  StringKey,
  StringRow,
  StringValueRow,
  ValueRow,
} from "../types.ts";
import {
  dailyStringPowerQuery,
  dailyYieldQuery,
  firstRecordQuery,
  lastRecordQuery,
  latestQuery,
  powerQuery,
  recordedHoursQuery,
  stringsQuery,
} from "./flux.ts";
import { testInflux, type InfluxSettings } from "./test.ts";
import { PointWriter, WRITE_OPTIONS } from "./writer.ts";

const TIMEOUT_MS = 30_000;

type Row = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0) || 0;
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const time = (r: Row) => DateTime.fromISO(str(r._time), { zone: "utc" });
const key = (r: Row): InverterKey => ({ inverter: str(r.inverter), group: str(r.group) });
const stringKey = (r: Row): StringKey => ({ ...key(r), string: str(r.string) });

class InfluxDatabase implements Database {
  private readonly client: InfluxDB;
  private readonly queries: QueryApi;
  private writer: PointWriter | undefined;

  constructor(private readonly settings: InfluxSettings) {
    this.client = new InfluxDB({
      url: settings.url,
      token: settings.token || undefined,
      timeout: TIMEOUT_MS,
    });
    this.queries = this.client.getQueryApi(settings.org);
  }

  lastRecord(system: string): Promise<DateTime | null> {
    return this.recordTime(lastRecordQuery(this.settings.bucket, system));
  }

  firstRecord(system: string): Promise<DateTime | null> {
    return this.recordTime(firstRecordQuery(this.settings.bucket, system));
  }

  private async recordTime(query: string): Promise<DateTime | null> {
    const [row] = await this.queries.collectRows<Row>(query);
    if (!row) return null;
    const found = time(row);
    return found.isValid ? found : null;
  }

  async recordedHours(system: string): Promise<DateTime[]> {
    const rows = await this.queries.collectRows<Row>(recordedHoursQuery(this.settings.bucket, system));
    return rows.map((r) => DateTime.fromISO(str(r._value), { zone: "utc" }));
  }

  async write(points: PointData[]): Promise<void> {
    this.writer ??= new PointWriter(
      this.client.getWriteApi(this.settings.org, this.settings.bucket, "s", WRITE_OPTIONS),
    );
    await this.writer.write(points);
  }

  async latest(system: string, since: DateTime): Promise<LatestRow[]> {
    const rows = await this.queries.collectRows<Row>(latestQuery(this.settings.bucket, system, since));
    const inverters = new Map<string, LatestRow>();
    for (const r of rows) {
      const k = key(r);
      const id = JSON.stringify(k);
      const entry = inverters.get(id) ?? { ...k, time: time(r), pac: 0, eday: 0, temperature: 0 };
      if (time(r) > entry.time) entry.time = time(r);
      if (r._field === "Pac") entry.pac = num(r._value);
      else if (r._field === "Eday") entry.eday = num(r._value);
      else if (r._field === "temperature") entry.temperature = num(r._value);
      inverters.set(id, entry);
    }
    return [...inverters.values()];
  }

  power(system: string, start: DateTime, stop: DateTime): Promise<ValueRow[]> {
    return this.values(powerQuery(this.settings.bucket, system, start, stop));
  }

  async strings(system: string, start: DateTime, stop: DateTime): Promise<StringRow[]> {
    const rows = await this.queries.collectRows<Row>(stringsQuery(this.settings.bucket, system, start, stop));
    const windows = new Map<string, StringRow>();
    for (const r of rows) {
      const k = stringKey(r);
      const id = JSON.stringify([k, r._time]);
      const entry = windows.get(id) ?? { ...k, time: time(r), pdc: 0, udc: 0 };
      if (r._field === "Pdc") entry.pdc = num(r._value);
      else if (r._field === "Udc") entry.udc = num(r._value);
      windows.set(id, entry);
    }
    return [...windows.values()];
  }

  async dailyStringPower(system: string, start: DateTime, stop: DateTime): Promise<StringValueRow[]> {
    const rows = await this.queries.collectRows<Row>(
      dailyStringPowerQuery(this.settings.bucket, system, start, stop),
    );
    return rows.map((r) => ({ ...stringKey(r), time: time(r), value: num(r._value) }));
  }

  dailyYield(system: string, start: DateTime): Promise<ValueRow[]> {
    return this.values(dailyYieldQuery(this.settings.bucket, system, start));
  }

  private async values(query: string): Promise<ValueRow[]> {
    const rows = await this.queries.collectRows<Row>(query);
    return rows.map((r) => ({ ...key(r), time: time(r), value: num(r._value) }));
  }

  async close(): Promise<void> {
    await this.writer?.close();
  }
}

const settingsOf = (s: DatabaseSettings): InfluxSettings => ({
  url: s.url ?? "",
  org: s.org ?? "",
  bucket: s.bucket ?? "",
  token: s.token ?? "",
});

export const influxdb2: DatabaseDriver = {
  type: "influxdb2",
  label: "InfluxDB 2",
  fields: [
    { key: "url", label: "URL", kind: "url", required: true, hint: "z. B. http://influxdb:8086" },
    { key: "org", label: "Organisation", kind: "text", required: true },
    { key: "bucket", label: "Bucket", kind: "text", required: true },
    {
      key: "token",
      label: "API-Token",
      kind: "secret",
      required: false,
      hint: "Braucht Lese- und Schreibrechte auf den Bucket.",
    },
  ],
  test: (settings, signal) => testInflux(settingsOf(settings), signal),
  open: (settings) => new InfluxDatabase(settingsOf(settings)),
};
