import { DateTime } from "luxon";
import type { Comparison } from "../comparison.ts";
import type { InverterKey } from "../database/types.ts";
import type { DailyYield, PowerCurve } from "../live.ts";

/**
 * The rules behind warnings, see specs/alerts. `unknown` means that the data says nothing
 * about the plant, so an existing warning neither ends nor starts.
 */
export type Verdict = { state: "problem"; text: string } | { state: "ok" } | { state: "unknown" };

const OK: Verdict = { state: "ok" };
const UNKNOWN: Verdict = { state: "unknown" };

export const BAD_DAYS = 3;
export const LOOK_BACK_DAYS = 14;
/** kWh per kWp: on darker days small differences are large shares. */
const MIN_REFERENCE_YIELD = 0.5;

const HOURS_WITHOUT_DATA = 24;

const WINDOW_MINUTES = 120;
/** Values come in steps of 10 minutes, timed by their start. */
const STEP_MINUTES = 10;
const AWAKE_WATTS = 100;

export const percent = (share: number) => `${Math.round(share * 100)} %`;

/**
 * Judges the values of the last days against a reference of the same unit. Only days
 * before `lastDataDay` count, because the last day with data can be incomplete.
 */
export function judgeDays(
  days: string[],
  actual: (number | null)[],
  reference: (number | null)[],
  lastDataDay: string,
  threshold: number,
  minReference = 0,
): { state: "problem"; share: number } | { state: "ok" | "unknown" } {
  const judged = days
    .map((day, i) => ({ day, actual: actual[i], reference: reference[i] }))
    .slice(-LOOK_BACK_DAYS)
    .filter(
      (d): d is { day: string; actual: number; reference: number } =>
        d.day < lastDataDay &&
        typeof d.actual === "number" &&
        typeof d.reference === "number" &&
        d.reference >= minReference,
    )
    .slice(-BAD_DAYS);
  const bad = (d: { actual: number; reference: number }) => (d.actual / d.reference) * 100 < threshold;
  const newest = judged.at(-1);
  if (!newest) return { state: "unknown" };
  if (!bad(newest)) return { state: "ok" };
  if (judged.length < BAD_DAYS || !judged.every(bad)) return { state: "unknown" };
  const sum = (key: "actual" | "reference") => judged.reduce((s, d) => s + d[key], 0);
  return { state: "problem", share: sum("actual") / sum("reference") };
}

/** Yield against the expected one from the irradiance. */
export function judgeYield(c: Comparison, lastDataDay: string, threshold: number): Verdict {
  if (!c.expected) return UNKNOWN;
  const result = judgeDays(
    c.days,
    c.plants[0]!.values,
    c.expected,
    lastDataDay,
    threshold,
    MIN_REFERENCE_YIELD,
  );
  if (result.state !== "problem") return { state: result.state };
  return {
    state: "problem",
    text: `Ertrag zu niedrig: an den letzten ${BAD_DAYS} auswertbaren Tagen zusammen nur ${percent(result.share)} des erwarteten Ertrags (Schwelle ${threshold} %).`,
  };
}

/** Yield against the mean of the others, on days with at least two of them. */
export function judgePeers(c: Comparison, lastDataDay: string, threshold: number): Verdict {
  const [own, ...others] = c.plants;
  const means = c.days.map((_, i) => {
    const values = others.map((p) => p.values[i]).filter((v) => typeof v === "number");
    return values.length >= 2 ? values.reduce((a, b) => a + b, 0) / values.length : null;
  });
  const result = judgeDays(c.days, own!.values, means, lastDataDay, threshold, MIN_REFERENCE_YIELD);
  if (result.state !== "problem") return { state: result.state };
  return {
    state: "problem",
    text: `Schlechter als die anderen Anlagen: an den letzten ${BAD_DAYS} auswertbaren Tagen je kWp zusammen nur ${percent(result.share)} von deren Mittel (Schwelle ${threshold} %).`,
  };
}

export const inverterId = (i: InverterKey) => JSON.stringify([i.group, i.inverter]);

/**
 * Looks for inverters without output while the others work. Returns a verdict per inverter
 * that delivered something in the days of `yields` or is in `active` (existing warnings).
 */
export function judgeInverters(
  power: PowerCurve,
  yields: DailyYield,
  active: ReadonlySet<string>,
): Map<string, Verdict> {
  const candidates = yields.series.filter(
    (s) => active.has(inverterId(s)) || s.points.some(([, wh]) => wh > 0),
  );
  const times = [...new Set(power.series.flatMap((s) => s.points.map(([t]) => t)))].sort();
  const newest = times.length > 0 ? Date.parse(times.at(-1)!) : 0;
  const window = times.filter((t) => Date.parse(t) > newest - WINDOW_MINUTES * 60_000);
  const covered =
    window.length > 0 && newest - Date.parse(window[0]!) >= (WINDOW_MINUTES - STEP_MINUTES) * 60_000;
  const watts = new Map(power.series.map((s) => [inverterId(s), new Map(s.points)]));

  const result = new Map<string, Verdict>();
  for (const inverter of candidates) {
    const id = inverterId(inverter);
    const own = watts.get(id);
    if (window.some((t) => (own?.get(t) ?? 0) > 0)) {
      result.set(id, OK);
      continue;
    }
    const others = candidates.filter((c) => c !== inverter).map((c) => watts.get(inverterId(c)));
    const awake =
      covered &&
      others.length > 0 &&
      window.every(
        (t) => others.reduce((sum, o) => sum + (o?.get(t) ?? 0), 0) / others.length >= AWAKE_WATTS,
      );
    const text = `Wechselrichter ${inverter.inverter} liefert nichts, während die anderen Strom erzeugen.`;
    result.set(id, awake ? { state: "problem", text } : UNKNOWN);
  }
  return result;
}

export interface DataFacts {
  now: DateTime;
  zone: string;
  intervalSeconds: number;
  /** False until the first import since the start of the service has finished. */
  imported: boolean;
  /** Last successful import, or since when the installation has been watched without one. */
  successSince: DateTime;
  everSucceeded: boolean;
  /** undefined: the database did not answer. */
  lastRecord: DateTime | null | undefined;
}

export function judgeData(f: DataFacts): Verdict {
  if (!f.imported) return UNKNOWN;
  const limit = f.now.minus({ hours: HOURS_WITHOUT_DATA, seconds: f.intervalSeconds });
  const at = (t: DateTime) => t.setZone(f.zone).setLocale("de").toFormat("dd.MM.yyyy, HH:mm 'Uhr'");
  const data = f.lastRecord ? ` Letzte Daten: ${at(f.lastRecord)}.` : "";
  if (f.successSince < limit)
    return {
      state: "problem",
      text: f.everSucceeded
        ? `Keine neuen Daten: Der letzte erfolgreiche Import war am ${at(f.successSince)}.${data}`
        : `Keine neuen Daten: Seit ${at(f.successSince)} ist noch kein Import gelungen.${data}`,
    };
  if (!f.everSucceeded || !f.lastRecord) return UNKNOWN;
  if (f.lastRecord >= limit) return OK;
  return {
    state: "problem",
    text: `Keine neuen Daten: Der Import läuft, aber der letzte Datensatz ist vom ${at(f.lastRecord)}.`,
  };
}
