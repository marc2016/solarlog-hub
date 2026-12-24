import { DateTime } from "luxon";
import type { Plant } from "./config/plant.ts";

/** What a plant earned, in euros. */
export interface Revenue {
  today: number;
  month: number;
  year: number;
  total: number;
  /** First day with a stored yield, or null without data. */
  since: string | null;
  /** The stored yields start later than the plant, so `total` is too low. */
  incomplete: boolean;
  /** Amounts rest on an assumed share of self-consumption. */
  estimated: boolean;
  /** Present when the purchase cost is known. */
  payback: { cost: number; share: number; expectedOn: string | null } | null;
}

/** Gap between commissioning and first yield that still counts as complete. */
const START_TOLERANCE_DAYS = 31;
/** Seasons differ, so an average needs a full year. */
const MIN_DAYS_FOR_FORECAST = 365;

/** Euros per kWh, or null while no feed-in tariff is entered. */
export function valuePerKwh(plant: Plant | undefined): number | null {
  if (plant?.feedInTariff === undefined) return null;
  const own = (plant.selfConsumption ?? 0) / 100;
  return ((1 - own) * plant.feedInTariff + own * (plant.electricityPrice ?? 0)) / 100;
}

/** `yields` are `[yyyy-MM-dd, Wh]`, oldest first; `today` is the local day. Null without a tariff. */
export function computeRevenue(
  plant: Plant | undefined,
  yields: [string, number][],
  today: string,
): Revenue | null {
  const rate = valuePerKwh(plant);
  if (!plant || rate === null) return null;
  const sum = (prefix: string) =>
    yields.reduce((s, [day, wh]) => (day.startsWith(prefix) ? s + wh : s), 0) * (rate / 1000);

  const days = (from: string, to: string) => DateTime.fromISO(to).diff(DateTime.fromISO(from), "days").days;
  const since = yields[0]?.[0] ?? null;
  const total = sum("");

  let payback: Revenue["payback"] = null;
  if (plant.cost !== undefined) {
    let expectedOn: string | null = null;
    const covered = since === null ? 0 : days(since, today);
    if (total > 0 && total < plant.cost && covered >= MIN_DAYS_FOR_FORECAST) {
      const remaining = Math.round((plant.cost - total) / (total / covered));
      const date = DateTime.fromISO(today).plus({ days: remaining });
      // Decades ahead, a date would only look precise.
      if (remaining < 50 * 365) expectedOn = date.toISODate();
    }
    payback = { cost: plant.cost, share: total / plant.cost, expectedOn };
  }
  return {
    today: sum(today),
    month: sum(today.slice(0, 7)),
    year: sum(today.slice(0, 4)),
    total,
    since,
    incomplete:
      since !== null &&
      plant.commissionedOn !== undefined &&
      days(plant.commissionedOn, since) > START_TOLERANCE_DAYS,
    estimated: Boolean(plant.selfConsumption),
    payback,
  };
}
