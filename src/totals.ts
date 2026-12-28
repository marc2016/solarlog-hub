import { DateTime } from "luxon";
import type { DatabaseConfig, Installation } from "./config/schema.ts";
import type { LiveData } from "./live.ts";
import { valuePerKwh } from "./revenue.ts";

export interface PeriodSums {
  today: number;
  month: number;
  year: number;
}

/** Sums over all own installations. */
export interface Totals {
  /** Number of own installations. */
  installations: number;
  /** Current power in W, from values of today only. */
  power: number;
  /** Yields in Wh. */
  energy: PeriodSums;
  /** Euros from the installations with a feed-in tariff; null when there are none. */
  revenue: (PeriodSums & { installations: number; estimated: boolean }) | null;
  /** Names of the installations without values of today. */
  withoutToday: string[];
  /** Installations whose values could not be read; the sums lack them. */
  failed: { name: string; error: string }[];
}

interface PlantValues {
  power: number;
  energy: PeriodSums;
  hasToday: boolean;
}

async function plantValues(
  installation: Installation,
  database: DatabaseConfig,
  live: LiveData,
  today: string,
): Promise<PlantValues> {
  const [current, yields] = await Promise.all([
    live.live(database, installation.name),
    live.yield(database, installation.name, DateTime.fromISO(today).ordinal),
  ]);
  const { start } = live.dayBounds(today)!;
  // The current values reach back 24 hours, so they may be those of yesterday evening.
  const inverters = current.inverters.filter((i) => DateTime.fromISO(i.time) >= start);
  const stored = new Map(yields.total);
  const hasToday = inverters.length > 0 || stored.has(today);
  // Either can be older than the other, and the yield never falls during a day.
  const energyToday = Math.max(
    inverters.reduce((s, i) => s + i.eday, 0),
    stored.get(today) ?? 0,
  );
  stored.set(today, energyToday);
  const sum = (prefix: string) =>
    [...stored].reduce((s, [day, wh]) => (day.startsWith(prefix) ? s + wh : s), 0);
  return {
    power: inverters.reduce((s, i) => s + i.pac, 0),
    energy: { today: energyToday, month: sum(today.slice(0, 7)), year: sum(today.slice(0, 4)) },
    hasToday,
  };
}

/** Adds up all own installations. Throws when none of them can be read. */
export async function computeTotals(
  all: Installation[],
  database: DatabaseConfig,
  live: LiveData,
): Promise<Totals> {
  const { date } = live.dayBounds(undefined)!;
  const own = all.filter((i) => !i.observed);
  const results = await Promise.allSettled(own.map((i) => plantValues(i, database, live, date)));

  const totals: Totals = {
    installations: own.length,
    power: 0,
    energy: { today: 0, month: 0, year: 0 },
    revenue: null,
    withoutToday: [],
    failed: [],
  };
  results.forEach((result, i) => {
    const { name, plant } = own[i]!;
    if (result.status === "rejected") {
      const { reason } = result as { reason: unknown };
      totals.failed.push({ name, error: reason instanceof Error ? reason.message : String(reason) });
      return;
    }
    const { power, energy, hasToday } = result.value;
    totals.power += power;
    addUp(totals.energy, energy, 1);
    if (!hasToday) totals.withoutToday.push(name);

    const rate = valuePerKwh(plant);
    if (rate === null) return;
    totals.revenue ??= { today: 0, month: 0, year: 0, installations: 0, estimated: false };
    addUp(totals.revenue, energy, rate / 1000);
    totals.revenue.installations++;
    if (plant?.selfConsumption) totals.revenue.estimated = true;
  });
  if (own.length > 0 && totals.failed.length === own.length) throw new Error(totals.failed[0]!.error);
  return totals;
}

function addUp(target: PeriodSums, values: PeriodSums, factor: number): void {
  target.today += values.today * factor;
  target.month += values.month * factor;
  target.year += values.year * factor;
}
