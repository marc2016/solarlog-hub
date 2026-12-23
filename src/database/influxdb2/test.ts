import type { ConnectionTestResult } from "../types.ts";

export interface InfluxSettings {
  url: string;
  org: string;
  bucket: string;
  token: string;
}

/**
 * Checks an InfluxDB connection without writing data:
 * 1. GET /health, 2. a tiny Flux query (read access to the bucket),
 * 3. a write request with an empty body (204 = writable, 403 = no write access).
 */
export async function testInflux(c: InfluxSettings, signal: AbortSignal): Promise<ConnectionTestResult> {
  const headers: Record<string, string> = c.token ? { authorization: `Token ${c.token}` } : {};
  const base = c.url;
  const q = (params: Record<string, string>) => new URLSearchParams(params).toString();
  const reason = async (res: Response) => {
    try {
      const body = (await res.json()) as { message?: string };
      return body.message ?? res.statusText;
    } catch {
      return res.statusText;
    }
  };

  const health = await fetch(`${base}/health`, { signal });
  if (!health.ok) return { ok: false, error: `InfluxDB antwortet nicht gesund (HTTP ${health.status})` };

  const query = await fetch(`${base}/api/v2/query?${q({ org: c.org })}`, {
    method: "POST",
    signal,
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({
      query: `from(bucket: ${JSON.stringify(c.bucket)}) |> range(start: -1m) |> limit(n: 1)`,
    }),
  });
  if (query.status === 401) return { ok: false, error: "Token ungültig oder fehlt" };
  if (query.status === 404) {
    return {
      ok: false,
      error: `Bucket "${c.bucket}" oder Organisation "${c.org}" nicht gefunden oder nicht lesbar: ${await reason(query)}`,
    };
  }
  if (!query.ok)
    return {
      ok: false,
      error: `Leseabfrage fehlgeschlagen (HTTP ${query.status}): ${await reason(query)}`,
    };
  await query.arrayBuffer();

  const write = await fetch(`${base}/api/v2/write?${q({ org: c.org, bucket: c.bucket, precision: "s" })}`, {
    method: "POST",
    signal,
    headers: { ...headers, "content-type": "text/plain; charset=utf-8" },
    body: "",
  });
  if (write.status === 403) return { ok: false, error: `Keine Schreibrechte für Bucket "${c.bucket}"` };
  if (write.status === 401) return { ok: false, error: "Token ungültig oder fehlt" };
  if (!write.ok)
    return {
      ok: false,
      error: `Schreibprüfung fehlgeschlagen (HTTP ${write.status}): ${await reason(write)}`,
    };
  return { ok: true, message: `Verbunden – Bucket "${c.bucket}" ist les- und schreibbar` };
}
