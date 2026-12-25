import { DateTime } from "luxon";
import type { Plant } from "./config/plant.ts";
import type { WeatherHour } from "./model.ts";
import { AnswerCache, coarse, fetchJson, noData, withParams } from "./publicService.ts";
import { PERFORMANCE_RATIO, siteOf } from "./reference.ts";

export interface Location {
  latitude: number;
  longitude: number;
}

export interface WeatherUrls {
  forecast: string;
  archive: string;
}
const URLS: WeatherUrls = {
  forecast: "https://api.open-meteo.com/v1/forecast",
  archive: "https://archive-api.open-meteo.com/v1/archive",
};

/** How far back the forecast service reaches; it allows 92 days. */
export const RECENT_DAYS = 90;
const TTL = 30 * 60_000;

/** Null unless the location was entered. */
export function locationOf(plant: Plant | undefined): Location | null {
  if (plant?.latitude === undefined || plant.longitude === undefined) return null;
  return { latitude: plant.latitude, longitude: plant.longitude };
}

export interface Forecast {
  /** Expected yield in Wh of today and tomorrow (yyyy-MM-dd); null when hours are missing. */
  days: { date: string; energy: number | null }[];
  /** Expected power of today in W, in steps of 10 minutes like the stored power. */
  power: [string, number][];
}

type Hour = { time: DateTime; values: (number | null)[] };

/** Weather and yield forecast from Open-Meteo, cached. */
export class WeatherData {
  private readonly cache: AnswerCache;

  constructor(
    private readonly urls: WeatherUrls = URLS,
    private readonly now: () => number = Date.now,
  ) {
    this.cache = new AnswerCache(now);
  }

  /** The hours from `start` up to, but not including `stop`. */
  async hours(location: Location, start: DateTime, stop: DateTime): Promise<WeatherHour[]> {
    const fields = ["cloud_cover", "direct_radiation", "diffuse_radiation"];
    const hours = await this.load(location, fields, {}, start, stop);
    return hours
      .filter((h) => h.time < stop)
      .map(({ time, values }) => ({
        time,
        cloudCover: values[0]!,
        directRadiation: values[1]!,
        diffuseRadiation: values[2]!,
      }));
  }

  /** Null unless location, angles and power are known. `today` is local midnight. */
  async forecast(plant: Plant | undefined, today: DateTime): Promise<Forecast | null> {
    const site = siteOf(plant);
    if (!site) return null;
    const days = [today, today.plus({ days: 1 }), today.plus({ days: 2 })] as const;
    const perRoof = await Promise.all(
      site.roofs.map(async ({ peakPower, tilt, azimuth }) => {
        const angles = { tilt: String(tilt), azimuth: String(azimuth) };
        const hours = await this.load(site, ["global_tilted_irradiance"], angles, days[0], days[2]);
        // 1 kWp is the power at 1000 W/m², so the irradiance is also W per kWp before losses.
        const factor = peakPower * PERFORMANCE_RATIO;
        return hours.map(({ time, values: [v] }) => ({
          time,
          watts: typeof v === "number" ? v * factor : null,
        }));
      }),
    );
    // Each value is the mean of the hour before its time. The roofs have the same hours.
    const expected = perRoof[0]!.map(({ time }, i) => {
      const watts = perRoof.map((hours) => hours[i]?.watts ?? null);
      return {
        end: time,
        watts: watts.every((w) => w !== null) ? watts.reduce((sum, w) => sum + w, 0) : null,
      };
    });
    const within = (start: DateTime, stop: DateTime) =>
      expected.filter((h) => h.end > start && h.end <= stop);
    return {
      days: [0, 1].map((i) => {
        const day = within(days[i]!, days[i + 1]!);
        const complete = day.length >= days[i + 1]!.diff(days[i]!, "hours").hours;
        return {
          date: days[i]!.toISODate()!,
          energy:
            complete && day.every((h) => h.watts !== null) ? day.reduce((sum, h) => sum + h.watts!, 0) : null,
        };
      }),
      power: curve(within(days[0], days[1])),
    };
  }

  /** Hourly values of `fields` with start <= time <= stop. */
  private async load(
    location: Location,
    fields: string[],
    params: Record<string, string>,
    start: DateTime,
    stop: DateTime,
  ): Promise<Hour[]> {
    const oldest = DateTime.fromMillis(this.now(), { zone: "utc" })
      .startOf("day")
      .minus({ days: RECENT_DAYS });
    const url = withParams(start.toUTC() < oldest ? this.urls.archive : this.urls.forecast, {
      latitude: coarse(location.latitude),
      longitude: coarse(location.longitude),
      hourly: fields.join(","),
      ...params,
      timeformat: "unixtime",
      start_date: start.toUTC().toISODate()!,
      end_date: stop.toUTC().toISODate()!,
    });
    const hours = await this.cache.get(url, TTL, async () => {
      const { hourly } = (await fetchJson(url)) as { hourly?: Record<string, unknown> };
      const columns = ["time", ...fields].map((f) => hourly?.[f]);
      if (!columns.every(Array.isArray)) throw noData(url);
      const [times, ...values] = columns as [number[], ...(number | null)[][]];
      return times.map((t, i) => ({
        time: DateTime.fromSeconds(t, { zone: "utc" }),
        values: values.map((column) => column[i] ?? null),
      }));
    });
    return hours.filter((h) => h.time >= start && h.time <= stop);
  }
}

/** Straight lines between the middles of the hours, without the night. */
function curve(hours: { end: DateTime; watts: number | null }[]): [string, number][] {
  const points: [string, number][] = [];
  hours.forEach((a, i) => {
    const b = hours[i + 1];
    if (!b || a.watts === null || b.watts === null || a.watts + b.watts === 0) return;
    const middle = a.end.minus({ minutes: 30 });
    for (let step = 0; step < 6; step++)
      points.push([
        middle.plus({ minutes: step * 10 }).toISO()!,
        Math.round(a.watts + ((b.watts - a.watts) * step) / 6),
      ]);
  });
  return points;
}
