import type { DateTime } from "luxon";
import type { BaseVars, JsValue } from "./parse/baseVars.ts";
import { localDay, toInfluxTime } from "./parse/time.ts";

export const MEASUREMENT_MIN = "solarlog_min";
export const MEASUREMENT_STRINGS = "solarlog_min_strings";
export const MEASUREMENT_DAY = "solarlog_day";
/** Default; an installation can name another one. */
export const MEASUREMENT_WEATHER = "open_meteo";

export interface InverterInfo {
  /** 0-based position in WRInfo, also the segment position in record lines. */
  index: number;
  name: string;
  type: string;
  power: number | null;
  group: string;
  strings: string[];
}

export interface MinuteValues {
  time: DateTime;
  pac: number;
  eday: number;
  temperature: number;
}
export interface StringValues {
  time: DateTime;
  pdc: number;
  udc: number;
}
export interface DayValues {
  time: DateTime;
  eday: number;
  pacMax: number;
}

export type FieldValue = { type: "float" | "int"; value: number };
/** A point ready for InfluxDB, also the shape of the golden test files. */
export interface PointData {
  measurement: string;
  tags: Record<string, string>;
  time: string;
  fields: Record<string, FieldValue>;
}

export class ConfigError extends Error {
  override name = "ConfigError";
}

const float = (value: number): FieldValue => ({ type: "float", value });
const int = (value: number): FieldValue => ({ type: "int", value });

export interface WeatherHour {
  time: DateTime;
  /** Percent at `time`. */
  cloudCover: number | null;
  /** W/m² on a flat surface, mean of the hour before `time`. */
  directRadiation: number | null;
  diffuseRadiation: number | null;
}

/** The points of open-meteo-exporter. InfluxDB refuses a field whose type changes. */
export function weatherPoints(hours: WeatherHour[], measurement: string, system: string): PointData[] {
  return hours.flatMap((h) => {
    const fields: Record<string, FieldValue> = {};
    if (h.cloudCover !== null) fields.cloud_cover = int(Math.round(h.cloudCover));
    if (h.directRadiation !== null) fields.direct_radiation = float(h.directRadiation);
    if (h.diffuseRadiation !== null) fields.diffuse_radiation = float(h.diffuseRadiation);
    if (Object.keys(fields).length === 0) return [];
    return [{ measurement, tags: { system }, time: toInfluxTime(h.time), fields }];
  });
}

/** `WR 1` -> `WR 01`, like the Python exporter (`name[:3] + name[3:].zfill(2)`). */
export function normaliseInverterName(name: string): string {
  if (!/^WR \d*/.test(name)) return name;
  return name.slice(0, 3) + name.slice(3).padStart(2, "0");
}

function groupOf(vars: BaseVars, inverterNumber: number): string {
  const groups = vars.AnlagenGrp;
  if (!Array.isArray(groups)) return "nogroup";
  for (const group of groups) {
    if (!Array.isArray(group)) continue;
    const members = group[1];
    if (Array.isArray(members) && members.includes(inverterNumber)) {
      const name = group[0];
      return name === null || name === undefined ? "nogroup" : String(name);
    }
  }
  return "nogroup";
}

function stringNames(entry: JsValue[]): string[] {
  const names = entry[6];
  if (Array.isArray(names) && names.length > 0) return names.map((n) => String(n));
  return ["String 1"];
}

/** Builds the inverter list from the parsed `base_vars.js`. */
export function invertersFromBaseVars(vars: BaseVars): InverterInfo[] {
  const wrInfo = vars.WRInfo;
  const entries = Array.isArray(wrInfo) ? wrInfo : [];
  const inverters: InverterInfo[] = [];
  entries.forEach((entry, index) => {
    if (!Array.isArray(entry)) return;
    const power = entry[2];
    inverters.push({
      index,
      name: normaliseInverterName(String(entry[4] ?? `WR ${index + 1}`)),
      type: String(entry[0] ?? ""),
      power: typeof power === "number" ? power : null,
      group: groupOf(vars, index + 1),
      strings: stringNames(entry),
    });
  });
  if (inverters.length === 0) throw new ConfigError("No inverter in config found");
  return inverters;
}

/**
 * Collects the datapoints of one inverter. Later records with the same
 * timestamp replace earlier ones; records before `firstDay` are dropped.
 */
export class InverterData {
  readonly minutes = new Map<number, MinuteValues>();
  readonly strings = new Map<string, Map<number, StringValues>>();
  readonly days = new Map<string, DayValues>();

  constructor(
    readonly info: InverterInfo,
    private readonly zone: string,
    /** yyyy-MM-dd in `zone`: the day of the last stored record. */
    private readonly firstDay: string,
  ) {
    for (const s of info.strings) this.strings.set(s, new Map());
  }

  private keep(time: DateTime): boolean {
    return localDay(time, this.zone) >= this.firstDay;
  }

  addMinute(values: MinuteValues, strings: StringValues[]): void {
    if (!this.keep(values.time)) return;
    const key = values.time.toMillis();
    this.minutes.set(key, values);
    this.info.strings.forEach((name, i) => {
      const s = strings[i];
      if (s) this.strings.get(name)!.set(key, s);
    });
  }

  addDay(values: DayValues): void {
    if (!this.keep(values.time)) return;
    this.days.set(localDay(values.time, this.zone), values);
  }

  get size(): number {
    let n = this.minutes.size + this.days.size;
    for (const m of this.strings.values()) n += m.size;
    return n;
  }

  clear(): void {
    this.minutes.clear();
    this.days.clear();
    for (const m of this.strings.values()) m.clear();
  }

  toPoints(system: string): PointData[] {
    const tags = { group: this.info.group, inverter: this.info.name, system };
    const points: PointData[] = [];
    for (const m of this.minutes.values()) {
      points.push({
        measurement: MEASUREMENT_MIN,
        tags,
        time: toInfluxTime(m.time),
        fields: { Eday: float(m.eday), Pac: float(m.pac), temperature: int(m.temperature) },
      });
    }
    for (const [name, values] of this.strings) {
      for (const s of values.values()) {
        points.push({
          measurement: MEASUREMENT_STRINGS,
          tags: { ...tags, string: name },
          time: toInfluxTime(s.time),
          fields: { Pdc: float(s.pdc), Udc: float(s.udc) },
        });
      }
    }
    for (const d of this.days.values()) {
      points.push({
        measurement: MEASUREMENT_DAY,
        tags,
        time: toInfluxTime(d.time),
        fields: { Eday: float(d.eday), PacMax: float(d.pacMax) },
      });
    }
    return points;
  }
}
