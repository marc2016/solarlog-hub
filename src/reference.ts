import { DateTime } from "luxon";
import type { Plant } from "./config/plant.ts";

/** Where a plant stands and how its modules face, as needed by the services below. */
export interface Site {
  latitude: number;
  longitude: number;
  tilt: number;
  /** 0 = south, -90 = east, 90 = west */
  azimuth: number;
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
/** A failed service is asked again only after this time. */
const FAILURE_TTL = 10 * 60_000;
const TIMEOUT_MS = 15_000;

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
  const { latitude, longitude, tilt, azimuth } = plant;
  if (latitude === undefined || longitude === undefined || tilt === undefined || azimuth === undefined)
    return null;
  return { latitude, longitude, tilt, azimuth };
}

/** Two decimals are about a kilometre: enough for the weather, and not the exact address. */
const coarse = (degrees: number) => degrees.toFixed(2);

/** Expected yields in kWh per kWp from public services, cached. */
export class ReferenceData {
  private readonly cache = new Map<string, { expires: number; value: Promise<unknown> }>();

  constructor(
    private readonly zone: string,
    private readonly urls: ReferenceUrls = URLS,
    private readonly now: () => number = Date.now,
  ) {}

  /** Expected yield per local day from satellite irradiance; days with gaps are left out. */
  dailyYields(site: Site, from: string, to: string): Promise<Map<string, number>> {
    const url = this.url(this.urls.openMeteo, {
      latitude: coarse(site.latitude),
      longitude: coarse(site.longitude),
      hourly: "global_tilted_irradiance",
      tilt: String(site.tilt),
      azimuth: String(site.azimuth),
      timezone: this.zone,
      start_date: from,
      end_date: to,
      models: "satellite_radiation_seamless",
    });
    return this.cached(url, IRRADIATION_TTL, async () => {
      const body = (await fetchJson(url)) as {
        hourly?: { time?: unknown; global_tilted_irradiance?: unknown };
      };
      const times = body.hourly?.time;
      const values = body.hourly?.global_tilted_irradiance;
      if (!Array.isArray(times) || !Array.isArray(values)) throw noData(url);
      return sumDays(times as string[], values as (number | null)[], this.zone);
    });
  }

  /** Long-term average yield per day for each month, January first. */
  monthlyAverages(site: Site): Promise<number[]> {
    const url = this.url(this.urls.pvgis, {
      lat: coarse(site.latitude),
      lon: coarse(site.longitude),
      peakpower: "1",
      loss: String(SYSTEM_LOSS_PERCENT),
      angle: String(site.tilt),
      aspect: String(site.azimuth),
      outputformat: "json",
    });
    return this.cached(url, MONTHLY_TTL, async () => {
      const body = (await fetchJson(url)) as {
        outputs?: { monthly?: { fixed?: { month: number; E_d: number }[] } };
      };
      const months = body.outputs?.monthly?.fixed;
      if (!Array.isArray(months) || months.length !== 12) throw noData(url);
      return [...months].sort((a, b) => a.month - b.month).map((m) => m.E_d);
    });
  }

  private url(base: string, params: Record<string, string>): string {
    return `${base}?${new URLSearchParams(params).toString()}`;
  }

  private cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
    const now = this.now();
    for (const [k, v] of this.cache) if (v.expires <= now) this.cache.delete(k);
    const hit = this.cache.get(key);
    if (hit) return hit.value as Promise<T>;
    const entry = { expires: now + ttl, value: load() };
    this.cache.set(key, entry);
    entry.value.catch(() => (entry.expires = this.now() + FAILURE_TTL));
    return entry.value;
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

const noData = (url: string) => new Error(`${new URL(url).host} liefert gerade keine Daten`);

async function fetchJson(url: string): Promise<unknown> {
  const { host } = new URL(url);
  let response: Response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": "solarlog-hub" },
    });
  } catch (err) {
    throw new Error(`${host} ist nicht erreichbar`, { cause: err });
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    // Open-Meteo explains itself in `reason`, PVGIS in `message`.
    const { reason, message } = (body ?? {}) as { reason?: unknown; message?: unknown };
    throw new Error(`${host} meldet: ${String(reason ?? message ?? `HTTP ${response.status}`)}`);
  }
  // During maintenance PVGIS redirects to a web page.
  if (body === null) throw noData(url);
  return body;
}
