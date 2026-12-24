import { DateTime } from "luxon";
import type { DatabaseConfig, Installation } from "./config/schema.ts";
import type { LiveData } from "./live.ts";
import { siteOf, type ReferenceData } from "./reference.ts";

const DAYS = 30;

export interface Comparison {
  /** The last 30 complete days (yyyy-MM-dd), oldest first. All values are kWh per kWp and day. */
  days: string[];
  /** The installation itself first, then the others with a known power. */
  plants: { id: string; name: string; observed: boolean; values: (number | null)[] }[];
  /** From the irradiance at the site; null without a site or when the service failed. */
  expected: (number | null)[] | null;
  /** Yield as a share of the expected one, over the days where both are known. */
  share: number | null;
  /** Long-term average of the current month. */
  normal: number | null;
  /** Messages of services that did not answer. */
  errors: string[];
}

/** Compares an installation with the others and with public reference data. Null without its power. */
export async function compare(
  installation: Installation,
  all: Installation[],
  database: DatabaseConfig,
  live: LiveData,
  reference: ReferenceData,
): Promise<Comparison | null> {
  if (installation.plant?.peakPower === undefined) return null;
  const today = DateTime.fromISO(live.dayBounds(undefined)!.date);
  const days = Array.from({ length: DAYS }, (_, i) => today.minus({ days: DAYS - i }).toISODate()!);

  const others = all.filter((i) => i.id !== installation.id && i.plant?.peakPower !== undefined);
  const plants = await Promise.all(
    [installation, ...others].map(async (i) => {
      const yields = new Map((await live.yield(database, i.name, DAYS + 1)).total);
      return {
        id: i.id,
        name: i.name,
        observed: i.observed ?? false,
        values: days.map((d) => {
          const wh = yields.get(d);
          return wh === undefined ? null : wh / 1000 / i.plant!.peakPower!;
        }),
      };
    }),
  );

  const errors: string[] = [];
  const optional = async <T>(load: Promise<T>): Promise<T | null> => {
    try {
      return await load;
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
      return null;
    }
  };
  const site = siteOf(installation.plant);
  const [daily, monthly] = site
    ? await Promise.all([
        optional(reference.dailyYields(site, days[0]!, days.at(-1)!)),
        optional(reference.monthlyAverages(site)),
      ])
    : [null, null];
  const expected = daily && days.map((d) => daily.get(d) ?? null);

  let actualSum = 0;
  let expectedSum = 0;
  plants[0]!.values.forEach((actual, i) => {
    const e = expected?.[i];
    if (actual === null || typeof e !== "number") return;
    actualSum += actual;
    expectedSum += e;
  });
  return {
    days,
    plants,
    expected,
    share: expectedSum > 0 ? actualSum / expectedSum : null,
    normal: monthly?.[today.month - 1] ?? null,
    errors,
  };
}
