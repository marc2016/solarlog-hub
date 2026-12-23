import type { DatabaseConfig } from "../config/schema.ts";
import { getDriver } from "./registry.ts";
import type { ConnectionTestResult } from "./types.ts";

/** Runs a driver's connection test; a timeout or a thrown error becomes a failed result. */
export async function testDatabase(
  config: Pick<DatabaseConfig, "type" | "settings">,
  timeoutMs = 15_000,
): Promise<ConnectionTestResult> {
  const signal = AbortSignal.timeout(timeoutMs);
  const timedOut = { ok: false as const, error: `Keine Antwort innerhalb von ${timeoutMs / 1000} s` };
  const timeout = new Promise<ConnectionTestResult>((resolve) =>
    signal.addEventListener("abort", () => resolve(timedOut), { once: true }),
  );
  const attempt = async (): Promise<ConnectionTestResult> => {
    try {
      return await getDriver(config.type).test(config.settings, signal);
    } catch (err) {
      if (signal.aborted) return timedOut;
      const cause = err instanceof Error && err.cause instanceof Error ? `: ${err.cause.message}` : "";
      return { ok: false, error: `${err instanceof Error ? err.message : String(err)}${cause}` };
    }
  };
  return Promise.race([attempt(), timeout]);
}
