import type { SourceConfig } from "../config/schema.ts";
import { invertersFromBaseVars } from "../model.ts";
import { parseBaseVars } from "../parse/baseVars.ts";
import { FtpSource } from "./ftp.ts";
import { LocalSource } from "./local.ts";
import type { Source } from "./types.ts";

export type SourceTestResult =
  | { ok: true; baseVarsFound: boolean; inverters: number | null; files: number; message: string }
  | { ok: false; error: string };

/** Logs in, lists the directory and looks for base_vars.js; never changes anything. */
export async function testSource(config: SourceConfig, timeoutMs = 15_000): Promise<SourceTestResult> {
  let source: Source | undefined;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<SourceTestResult>((resolve) => {
    timer = setTimeout(
      () => resolve({ ok: false, error: `Keine Antwort innerhalb von ${timeoutMs / 1000} s` }),
      timeoutMs,
    );
  });
  const attempt = (async (): Promise<SourceTestResult> => {
    try {
      source =
        config.type === "ftp"
          ? await FtpSource.connect(config, timeoutMs)
          : new LocalSource(config.directory);
      const names = await source.list();
      if (!names.includes("base_vars.js")) {
        return {
          ok: true,
          baseVarsFound: false,
          inverters: null,
          files: names.length,
          message: `Verbunden – base_vars.js nicht gefunden (${names.length} Dateien im Verzeichnis)`,
        };
      }
      let inverters: number | null = null;
      try {
        inverters = invertersFromBaseVars(parseBaseVars(await source.read("base_vars.js"))).length;
      } catch {
        inverters = null;
      }
      const what = inverters === null ? "keine Wechselrichter erkannt" : `${inverters} Wechselrichter`;
      return {
        ok: true,
        baseVarsFound: true,
        inverters,
        files: names.length,
        message: `Verbunden – base_vars.js gefunden, ${what}`,
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  })();
  try {
    return await Promise.race([attempt, timeout]);
  } finally {
    clearTimeout(timer);
    void attempt.finally(() => source?.close().catch(() => undefined));
  }
}
