import { existsSync } from "node:fs";
import { IANAZone } from "luxon";

/** Process settings read from the environment (see specs/import-scheduling). */
export interface Env {
  dataDir: string;
  httpPort: number;
  timezone: string;
  adminPassword: string | undefined;
  verbose: boolean;
  /** Trust X-Forwarded-* headers from a reverse proxy. */
  trustProxy: boolean;
}

export class EnvError extends Error {
  override name = "EnvError";
}

const truthy = (v: string | undefined) => ["true", "1", "yes"].includes((v ?? "").trim().toLowerCase());

/** Loads `.env` from the working directory into process.env (existing variables win). */
export function loadDotEnv(path = ".env"): void {
  if (existsSync(path)) process.loadEnvFile(path);
}

export function readEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const errors: string[] = [];

  const portRaw = source.HTTP_PORT?.trim() || "8080";
  const httpPort = Number(portRaw);
  if (!/^\d+$/.test(portRaw) || httpPort < 1 || httpPort > 65535) {
    errors.push(`HTTP_PORT must be a port number between 1 and 65535, got "${portRaw}"`);
  }

  const timezone = source.TIMEZONE?.trim() || "Europe/Berlin";
  if (!IANAZone.isValidZone(timezone)) {
    errors.push(`TIMEZONE must be an IANA time zone such as Europe/Berlin, got "${timezone}"`);
  }

  if (errors.length > 0) throw new EnvError(errors.join("; "));

  return {
    dataDir: source.DATA_DIR?.trim() || "/data",
    httpPort,
    timezone,
    adminPassword: source.ADMIN_PASSWORD ? source.ADMIN_PASSWORD : undefined,
    verbose: truthy(source.VERBOSE),
    trustProxy: truthy(source.TRUST_PROXY),
  };
}
