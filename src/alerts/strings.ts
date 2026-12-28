import type { StringKey } from "../database/types.ts";
import type { StringDays } from "../live.ts";
import { BAD_DAYS, inverterId, judgeDays, percent, type Verdict } from "./rules.ts";

/** Share of the best day below which a day is too dark to say anything. */
const DARK_DAY = 0.2;
const MIN_REFERENCE_DAYS = 5;
/** Share of the average string below which an input counts as unused. */
const MIN_RATIO = 0.05;

export const stringId = (s: StringKey) => JSON.stringify([s.group, s.inverter, s.string]);

/** Watts per string id. */
type Day = Map<string, number>;

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};
const level = (day: Day) => mean([...day.values()]);

/** The days that say something, oldest first, without the strings of inverters that delivered nothing. */
function usableDays(strings: StringDays[]): Map<string, Day> {
  const inverters = new Map<string, number>();
  const perInverter = (s: StringKey, day: string) => `${day}|${inverterId(s)}`;
  for (const s of strings)
    for (const [day, watts] of s.points) {
      const key = perInverter(s, day);
      inverters.set(key, (inverters.get(key) ?? 0) + watts);
    }
  const days = new Map<string, Day>();
  for (const s of strings)
    for (const [day, watts] of s.points) {
      if (inverters.get(perInverter(s, day))! <= 0) continue;
      if (!days.has(day)) days.set(day, new Map());
      days.get(day)!.set(stringId(s), watts);
    }
  const best = Math.max(0, ...[...days.values()].map(level));
  return new Map(
    [...days].filter(([, d]) => level(d) >= best * DARK_DAY).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
}

/** How strong each string usually is, relative to the average string of the installation. */
function usualRatios(reference: StringDays[]): Map<string, number> {
  const shares = new Map<string, number[]>();
  for (const day of usableDays(reference).values()) {
    const average = level(day);
    for (const [id, watts] of day) shares.set(id, [...(shares.get(id) ?? []), watts / average]);
  }
  return new Map(
    [...shares]
      .filter(([, s]) => s.length >= MIN_REFERENCE_DAYS)
      .map(([id, s]): [string, number] => [id, median(s)])
      .filter(([, ratio]) => ratio >= MIN_RATIO),
  );
}

/**
 * Looks for strings that are weak compared with the others and with their own past
 * (specs/alerts). Returns a verdict per string in `recent`.
 */
export function judgeStrings(
  recent: StringDays[],
  reference: StringDays[],
  lastDataDay: string,
  threshold: number,
): Map<string, Verdict> {
  const days = usableDays(recent);
  const ratios = usualRatios(reference);
  /** Power that the other strings let expect on a day. */
  const expected = (id: string, day: Day): number | null => {
    const ratio = ratios.get(id);
    const others = [...day].filter(([other]) => other !== id && ratios.has(other));
    if (ratio === undefined || others.length === 0) return null;
    return ratio * median(others.map(([other, watts]) => watts / ratios.get(other)!)) || null;
  };

  const verdicts = new Map<string, Verdict>();
  for (const s of recent) {
    const id = stringId(s);
    const values = [...days.values()];
    const result = judgeDays(
      [...days.keys()],
      values.map((day) => day.get(id) ?? null),
      values.map((day) => expected(id, day)),
      lastDataDay,
      threshold,
    );
    if (result.state !== "problem") {
      verdicts.set(id, { state: result.state });
      continue;
    }
    const sameName = recent.some((o) => o.inverter === s.inverter && o.group !== s.group);
    const inverter = sameName ? `${s.inverter} (${s.group})` : s.inverter;
    verdicts.set(id, {
      state: "problem",
      text: `${s.string} an Wechselrichter ${inverter} ist schwach: an den letzten ${BAD_DAYS} auswertbaren Tagen zusammen nur ${percent(result.share)} der Leistung, die nach den anderen Strings zu erwarten ist (Schwelle ${threshold} %).`,
    });
  }
  return verdicts;
}
