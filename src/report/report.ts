import type { DateTime } from "luxon";
import type { Fault } from "../alerts/monitor.ts";
import type { Plant } from "../config/plant.ts";
import { computeRevenue } from "../revenue.ts";

/** Everything the report about one installation is made of. */
export interface PlantFacts {
  name: string;
  plant: Plant | undefined;
  /** All stored daily yields (yyyy-MM-dd, Wh), oldest first. */
  yields: [string, number][];
  /** Warnings that were active during the month, oldest first. */
  faults: Fault[];
  /** Warnings are switched on. */
  watched: boolean;
}

/** The same month of the year before. */
export interface PreviousYear {
  /** Wh of the whole month as stored. */
  energy: number;
  /** Sums over the days with a yield in both years. */
  common: { now: number; before: number; days: number };
  /** Days of one of the years were left out. */
  partial: boolean;
}

export interface PlantReport {
  name: string;
  /** Wh, or null without any yield in the month. */
  energy: number | null;
  previous: PreviousYear | null;
  /** Euros, or null without a tariff or without yields. */
  revenue: number | null;
  /** The revenue rests on an assumed share of self-consumption. */
  estimated: boolean;
  /** Days without a yield since the first stored one. */
  missingDays: number;
  /** First stored day when it is within the month. */
  startsOn: string | null;
  /** Equal problems are listed once with all their periods. */
  problems: { text: string; periods: { since: string; endedAt: string | null }[] }[];
  watched: boolean;
}

export interface MonthlyReport {
  /** Start of the month in the time zone of the plants. */
  month: DateTime;
  plants: PlantReport[];
  /** Set when problems were not recorded from the start of the month on. */
  problemsSince: DateTime | null;
}

const day = (t: DateTime) => t.toISODate()!;

export function reportPlant(facts: PlantFacts, month: DateTime): PlantReport {
  const { name, plant, yields, faults, watched } = facts;
  const stored = new Map(yields);
  const daysOf = (start: DateTime) =>
    Array.from({ length: start.daysInMonth! }, (_, i) => day(start.plus({ days: i })));
  const days = daysOf(month);
  const present = days.filter((d) => stored.has(d));
  const sum = (list: string[]) => list.reduce((s, d) => s + stored.get(d)!, 0);

  const before = month.minus({ years: 1 });
  const daysBefore = daysOf(before);
  const presentBefore = daysBefore.filter((d) => stored.has(d));
  const yearBefore = (d: string) => `${before.year}${d.slice(4)}`;
  const common = present.filter((d) => stored.has(yearBefore(d)));

  const first = yields[0]?.[0];
  const expected = first === undefined ? [] : days.filter((d) => d >= first);
  const revenue = present.length > 0 ? computeRevenue(plant, yields, days.at(-1)!) : null;

  const problems = new Map<string, PlantReport["problems"][number]>();
  for (const { kind, inverter, text, since, endedAt } of faults) {
    const key = JSON.stringify([kind, inverter]);
    const problem = problems.get(key) ?? { text, periods: [] };
    problem.text = text; // the newest one
    problem.periods.push({ since, endedAt });
    problems.set(key, problem);
  }

  return {
    name,
    energy: present.length > 0 ? sum(present) : null,
    previous:
      presentBefore.length > 0
        ? {
            energy: sum(presentBefore),
            common: { now: sum(common), before: sum(common.map(yearBefore)), days: common.length },
            // February has a day more in some years.
            partial: common.length < Math.min(days.length, daysBefore.length),
          }
        : null,
    revenue: revenue?.month ?? null,
    estimated: revenue?.estimated ?? false,
    missingDays: expected.length - present.length,
    startsOn: first !== undefined && first > days[0]! && first <= days.at(-1)! ? first : null,
    problems: [...problems.values()],
    watched,
  };
}
