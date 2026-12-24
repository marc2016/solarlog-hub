/** What the clients of public services (reference yields, weather) have in common. */

/** A failed service is asked again only after this time. */
const FAILURE_TTL = 10 * 60_000;
const TIMEOUT_MS = 15_000;

/** Two decimals are about a kilometre: enough for the weather, and not the exact address. */
export const coarse = (degrees: number) => degrees.toFixed(2);

export const withParams = (base: string, params: Record<string, string>) =>
  `${base}?${new URLSearchParams(params).toString()}`;

/** Keeps answers for a while, failures only shortly. */
export class AnswerCache {
  private readonly entries = new Map<string, { expires: number; value: Promise<unknown> }>();

  constructor(private readonly now: () => number) {}

  get<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
    const now = this.now();
    for (const [k, v] of this.entries) if (v.expires <= now) this.entries.delete(k);
    const hit = this.entries.get(key);
    if (hit) return hit.value as Promise<T>;
    const entry = { expires: now + ttl, value: load() };
    this.entries.set(key, entry);
    entry.value.catch(() => (entry.expires = this.now() + FAILURE_TTL));
    return entry.value;
  }
}

/** The service answered, but not with what was asked for. */
export const noData = (url: string) => new Error(`${new URL(url).host} liefert gerade keine Daten`);

/** Fetches JSON; errors have a German message that names the service. */
export async function fetchJson(url: string): Promise<unknown> {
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
