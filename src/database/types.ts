import type { DateTime } from "luxon";
import type { PointData } from "../model.ts";

/**
 * The contract between Solarlog Hub and a database. To support another database,
 * implement `DatabaseDriver` in its own folder and add it to `registry.ts`;
 * configuration, API, import and web interface follow from `fields`.
 */
export interface DatabaseDriver {
  /** Stored in config.json; never change it once released. */
  readonly type: string;
  /** Name shown in the UI. */
  readonly label: string;
  readonly fields: readonly SettingField[];
  /** Checks access without writing data points. `settings` are validated. */
  test(settings: DatabaseSettings, signal: AbortSignal): Promise<ConnectionTestResult>;
  /** Must not fail for an unreachable server; the calls on the result do. */
  open(settings: DatabaseSettings): Database;
}

/** One setting of a database type (German texts: they are shown in the UI). */
export interface SettingField {
  key: string;
  label: string;
  /** `url`: http(s) address, stored without a trailing slash. `secret`: never returned by the API. */
  kind: "text" | "url" | "secret";
  required: boolean;
  hint?: string;
}

export type DatabaseSettings = Record<string, string>;

export type ConnectionTestResult = { ok: true; message: string } | { ok: false; error: string };

/** An open connection. `system` is the installation's name. */
export interface Database {
  /** Time of the newest minute record of `system`, or null when there is none. */
  lastRecord(system: string): Promise<DateTime | null>;
  /** Time of the oldest minute record of `system`, or null when there is none. */
  firstRecord(system: string): Promise<DateTime | null>;
  /** Starts of the UTC hours with a minute record of any inverter, each once, in any order. */
  recordedHours(system: string): Promise<DateTime[]>;
  /** Stores points; writing the same point again must replace it. */
  write(points: PointData[]): Promise<void>;
  /** Newest minute values since `since`, one row per inverter. */
  latest(system: string, since: DateTime): Promise<LatestRow[]>;
  /** Mean power per inverter in 10-minute windows, timed by the start of the window. */
  power(system: string, start: DateTime, stop: DateTime): Promise<ValueRow[]>;
  /** Mean DC power and voltage per string in 10-minute windows, timed by the start of the window. */
  strings(system: string, start: DateTime, stop: DateTime): Promise<StringRow[]>;
  /** Mean DC power per string in windows of 24 hours from `start` on, timed by the start of the window. */
  dailyStringPower(system: string, start: DateTime, stop: DateTime): Promise<StringValueRow[]>;
  /** Daily yields per inverter since `start`, timed at local midnight. */
  dailyYield(system: string, start: DateTime): Promise<ValueRow[]>;
  close(): Promise<void>;
}

export interface InverterKey {
  inverter: string;
  group: string;
}
export interface StringKey extends InverterKey {
  string: string;
}
export interface LatestRow extends InverterKey {
  time: DateTime;
  pac: number;
  eday: number;
  temperature: number;
}
export interface ValueRow extends InverterKey {
  time: DateTime;
  value: number;
}
export interface StringRow extends StringKey {
  time: DateTime;
  pdc: number;
  udc: number;
}
export interface StringValueRow extends StringKey {
  time: DateTime;
  value: number;
}
