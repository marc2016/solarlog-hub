import type { Location } from "./weather.ts";
import { AnswerCache, fetchJson, noData, withParams } from "./publicService.ts";

export interface Place extends Location {
  name: string;
  /** ISO 3166-2 code of the state, e.g. "DE-NW". */
  region: string | null;
}

export interface PlacesOptions {
  url?: string;
  /** The usage policy of Nominatim allows one request per second. */
  pauseMs?: number;
  now?: () => number;
}

const DAY = 24 * 60 * 60_000;
const MAX_HITS = "5";

interface Answer {
  display_name?: unknown;
  lat?: unknown;
  lon?: unknown;
  address?: Record<string, unknown>;
}

const regionOf = (answer: Answer): string | null => {
  const code = answer.address?.["ISO3166-2-lvl4"];
  return typeof code === "string" ? code : null;
};

/** Finds places with Nominatim, the search of OpenStreetMap. */
export class Places {
  private readonly url: string;
  private readonly pauseMs: number;
  private readonly cache: AnswerCache;
  private queue: Promise<unknown> = Promise.resolve();

  constructor({
    url = "https://nominatim.openstreetmap.org",
    pauseMs = 1000,
    now = Date.now,
  }: PlacesOptions = {}) {
    this.url = url;
    this.pauseMs = pauseMs;
    this.cache = new AnswerCache(now);
  }

  search(query: string): Promise<Place[]> {
    const url = withParams(`${this.url}/search`, {
      q: query,
      format: "jsonv2",
      addressdetails: "1",
      limit: MAX_HITS,
      "accept-language": "de",
    });
    return this.cache.get(url, DAY, async () => {
      const body = await this.request(url);
      if (!Array.isArray(body)) throw noData(url);
      return (body as Answer[])
        .map((a) => ({
          name: String(a.display_name),
          latitude: Number(a.lat),
          longitude: Number(a.lon),
          region: regionOf(a),
        }))
        .filter((p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude));
    });
  }

  /** The state of a location, null outside of any (on the sea). */
  region({ latitude, longitude }: Location): Promise<string | null> {
    const url = withParams(`${this.url}/reverse`, {
      // About a hundred metres: exact enough for a state.
      lat: latitude.toFixed(3),
      lon: longitude.toFixed(3),
      format: "jsonv2",
      zoom: "5",
    });
    return this.cache.get(url, 30 * DAY, async () => regionOf((await this.request(url)) as Answer));
  }

  /** One request after the other, with a pause in between. */
  private request(url: string): Promise<unknown> {
    const answer = this.queue.then(() => fetchJson(url));
    this.queue = answer
      .catch(() => undefined)
      .then(() => new Promise((resolve) => setTimeout(resolve, this.pauseMs).unref()));
    return answer;
  }
}
