import { DateTime } from "luxon";
import { roofsOf, type Plant, type Roof } from "./config/plant.ts";
import { AnswerCache, coarse, fetchJson, noData, withParams } from "./publicService.ts";

/** Where a plant stands and how its modules face, as needed by the services below. */
export interface Site {
  latitude: number;
  longitude: number;
  /** At least one. */
  roofs: Roof[];
}

/**
 * Share of the irradiated energy that a plant delivers; the rest is lost to heat, wiring,
 * inverter and dirt. Usual for roof plants, and close to the 14 % system loss that PVGIS
 * assumes plus its own temperature losses.
 */
export const PERFORMANCE_RATIO = 0.8;
const SYSTEM_LOSS_PERCENT = 14;

const HOUR = 3_600_000;
const IRRADIATION_TTL = 6 * HOUR;
const MONTHLY_TTL = 30 * 24 * HOUR;

export interface ReferenceUrls {
  openMeteo: string;
  pvgis: string;
}
const URLS: ReferenceUrls = {
  openMeteo: "https://satellite-api.open-meteo.com/v1/archive",
  pvgis: "https://re.jrc.ec.europa.eu/api/v5_3/PVcalc",
};

/** Null unless every needed fact is known. */
export function siteOf(plant: Plant | undefined): Site | null {
  if (!plant) return null;
  const { latitude, longitude } = plant;
  const roofs = roofsOf(plant);
  if (latitude === undefined || longitude === undefined || roofs.length === 0) return null;
  return { latitude, longitude, roofs };
}

/** Mean of a value per kWp over the roofs, weighted by their power. `values` has one entry per roof. */
function weightedMean(roofs: Roof[], values: number[]): number {
  const total = roofs.reduce((sum, r) => sum + r.peakPower, 0);
  return roofs.reduce((sum, r, i) => sum + values[i]! * r.peakPower, 0) / total;
}

/** Expected yields in kWh per kWp from public services, cached. */
export class ReferenceData {
  private readonly cache: AnswerCache;

  constructor(
    private readonly zone: string,
    private readonly urls: ReferenceUrls = URLS,
    now: () => number = Date.now,
  ) {
    this.cache = new AnswerCache(now);
  }

  /** Expected yield per local day from satellite irradiance; days with gaps are left out. */
  async dailyYields(site: Site, from: string, to: string): Promise<Map<string, number>> {
    const perRoof = await Promise.all(site.roofs.map((roof) => this.roofYields(site, roof, from, to)));
    const result = new Map<string, number>();
    for (const day of perRoof[0]!.keys()) {
      const values = perRoof.map((yields) => yields.get(day));
      if (values.every((v) => v !== undefined)) result.set(day, weightedMean(site.roofs, values));
    }
    return result;
  }

  /** Long-term average yield per day for each month, January first. */
  async monthlyAverages(site: Site): Promise<number[]> {
    const perRoof = await Promise.all(site.roofs.map((roof) => this.roofAverages(site, roof)));
    return perRoof[0]!.map((_, month) =>
      weightedMean(
        site.roofs,
        perRoof.map((averages) => averages[month]!),
      ),
    );
  }

  private roofYields(site: Site, roof: Roof, from: string, to: string): Promise<Map<string, number>> {
    const url = withParams(this.urls.openMeteo, {
      latitude: coarse(site.latitude),
      longitude: coarse(site.longitude),
      hourly: "global_tilted_irradiance",
      tilt: String(roof.tilt),
      azimuth: String(roof.azimuth),
      timezone: this.zone,
      start_date: from,
      end_date: to,
      models: "satellite_radiation_seamless",
    });
    return this.cache.get(url, IRRADIATION_TTL, async () => {
      const body = (await fetchJson(url)) as {
        hourly?: { time?: unknown; global_tilted_irradiance?: unknown };
      };
      const times = body.hourly?.time;
      const values = body.hourly?.global_tilted_irradiance;
      if (!Array.isArray(times) || !Array.isArray(values)) throw noData(url);
      return sumDays(times as string[], values as (number | null)[], this.zone);
    });
  }

  private roofAverages(site: Site, roof: Roof): Promise<number[]> {
    const url = withParams(this.urls.pvgis, {
      lat: coarse(site.latitude),
      lon: coarse(site.longitude),
      peakpower: "1",
      loss: String(SYSTEM_LOSS_PERCENT),
      angle: String(roof.tilt),
      aspect: String(roof.azimuth),
      outputformat: "json",
    });
    return this.cache.get(url, MONTHLY_TTL, async () => {
      const body = (await fetchJson(url)) as {
        outputs?: { monthly?: { fixed?: { month: number; E_d: number }[] } };
      };
      const months = body.outputs?.monthly?.fixed;
      if (!Array.isArray(months) || months.length !== 12) throw noData(url);
      return [...months].sort((a, b) => a.month - b.month).map((m) => m.E_d);
    });
  }
}

/** Satellites skip an hour or two on many days; longer gaps stay open. */
const MAX_GAP_HOURS = 3;

/** Fills short gaps with the straight line between the values around them. */
function fillGaps(values: (number | null)[]): (number | null)[] {
  const result = [...values];
  for (let i = 0; i < values.length; i++) {
    if (typeof values[i] === "number") continue;
    let end = i;
    while (end < values.length && typeof values[end] !== "number") end++;
    const before = values[i - 1];
    const after = values[end];
    if (end - i <= MAX_GAP_HOURS && typeof before === "number" && typeof after === "number")
      for (let k = i; k < end; k++) result[k] = before + ((after - before) * (k - i + 1)) / (end - i + 1);
    i = end;
  }
  return result;
}

/** Hourly W/m² (mean of the hour, so also Wh/m²) to kWh per kWp and day. */
function sumDays(times: string[], values: (number | null)[], zone: string): Map<string, number> {
  const filled = fillGaps(values);
  const days = new Map<string, { sum: number; hours: number }>();
  times.forEach((time, i) => {
    const value = filled[i];
    if (typeof value !== "number") return;
    const day = days.get(time.slice(0, 10)) ?? { sum: 0, hours: 0 };
    day.sum += value;
    day.hours++;
    days.set(time.slice(0, 10), day);
  });
  const result = new Map<string, number>();
  for (const [date, { sum, hours }] of days) {
    const start = DateTime.fromISO(date, { zone });
    // 23 or 25 hours when the clocks change
    const expected = start.plus({ days: 1 }).diff(start, "hours").hours;
    // 1 kWp is the power at 1000 W/m², so kWh/m² are also kWh/kWp before losses.
    if (hours >= Math.min(24, expected)) result.set(date, (sum / 1000) * PERFORMANCE_RATIO);
  }
  return result;
}
