import { DateTime } from "luxon";
import { type DayRange, SourceFileError, type Source } from "./types.ts";

const FIXED_FILES = ["base_vars.js", "days.js", "days_hist.js", "min_day.js"];
/** Looking for older minute files ends after this many days in a row without one. */
const MAX_MISSING_DAYS = 31;
const MAX_BYTES = 20 * 1024 * 1024;

/**
 * The files of a Solar-Log web page. HTTP offers no directory listing, so the names of the
 * minute files are derived from the date and checked one by one. Requests never run in
 * parallel: older devices answer only a few at a time.
 */
export class HttpSource implements Source {
  constructor(
    /** Ends with a slash. */
    private readonly url: string,
    private readonly timeoutMs = 30_000,
  ) {}

  async list(ranges: DayRange[] = []): Promise<string[]> {
    const found: string[] = [];
    for (const name of FIXED_FILES) if (await this.exists(name)) found.push(name);
    for (const range of ranges) found.push(...(await this.minuteFiles(range)));
    return found;
  }

  private async minuteFiles(range: DayRange): Promise<string[]> {
    const found: string[] = [];
    // Newest first: how far back a device keeps minute files is unknown.
    let missing = 0;
    let day = DateTime.fromISO(range.to, { zone: "utc" });
    const from = DateTime.fromISO(range.from, { zone: "utc" });
    for (; day >= from && missing < MAX_MISSING_DAYS; day = day.minus({ days: 1 })) {
      const name = `min${day.toFormat("yyMMdd")}.js`;
      if (await this.exists(name)) {
        found.push(name);
        missing = 0;
      } else missing++;
    }
    return found;
  }

  async read(name: string): Promise<string> {
    const response = await this.request(name);
    if (!response) throw new SourceFileError(name, new Error("not found"));
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body ?? []) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new SourceFileError(name, new Error("file is too large"));
      chunks.push(chunk);
    }
    const text = Buffer.concat(chunks).toString("latin1");
    if (isPage(text)) throw new SourceFileError(name, new Error("not found, the server sent a web page"));
    return text;
  }

  async close(): Promise<void> {}

  private async exists(name: string): Promise<boolean> {
    // Not HEAD: the web server of a Solar-Log may not know it.
    const response = await this.request(name);
    if (!response?.body) return false;
    // Leaving the loop cancels the rest of the download.
    for await (const chunk of response.body) return !isPage(Buffer.from(chunk).toString("latin1"));
    return false;
  }

  /** Null when the file does not exist. Rejects when the server cannot be used. */
  private async request(name: string): Promise<Response | null> {
    const url = new URL(name, this.url);
    let response: Response;
    try {
      response = await fetch(url, {
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: { "cache-control": "no-cache", "user-agent": "solarlog-hub" },
      });
    } catch (err) {
      throw new Error(`${url.host} is not reachable: ${reason(err)}`, { cause: err });
    }
    if (response.ok) return response;
    await response.body?.cancel();
    if (response.status === 404 || response.status === 410) return null;
    throw new Error(`${url.host} answered with HTTP ${response.status} for ${name}`);
  }
}

/**
 * Many web servers answer with a page instead of 404 for a missing file. The content type
 * would not tell: small devices may send text/html for every file.
 */
const isPage = (text: string) => text.trimStart().startsWith("<");

/** fetch() hides the reason, e.g. ECONNREFUSED, in `cause`. */
function reason(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  if (err.name === "TimeoutError") return "no answer in time";
  const cause = err.cause as { code?: string; message?: string } | undefined;
  return cause?.code ?? cause?.message ?? err.message;
}
