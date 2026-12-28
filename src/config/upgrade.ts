import { randomUUID } from "node:crypto";
import {
  buildDatabase,
  buildInstallation,
  CONFIG_VERSION,
  isObject,
  parseList,
  parseStoredConfig,
  ValidationError,
  type DatabaseConfig,
  type StoredConfig,
} from "./schema.ts";

/** Describes what is wrong without ever including a value, which could be a secret. */
export const describeError = (err: unknown) =>
  err instanceof ValidationError
    ? Object.entries(err.fields)
        .map(([field, message]) => `${field}: ${message}`)
        .join("; ")
    : String(err);

/**
 * Turns the single InfluxDB connection of older versions into a database entry.
 * Returns undefined, with a notice, when it was never set up completely.
 */
export function databaseFromInflux(
  influx: Record<string, unknown>,
  origin: string,
  notices: string[],
): DatabaseConfig | undefined {
  if (!["url", "org", "bucket", "token"].some((k) => influx[k])) return undefined;
  try {
    return buildDatabase(
      { type: "influxdb2", name: "InfluxDB", settings: influx },
      undefined,
      [],
      randomUUID(),
    );
  } catch (err) {
    notices.push(
      `InfluxDB settings from ${origin} are incomplete (${describeError(err)}). Add them in the web UI.`,
    );
    return undefined;
  }
}

/** Converts a config file of an older version. Throws when it is invalid or not older. */
export function upgradeConfig(raw: Record<string, unknown>, notices: string[]): StoredConfig {
  if (raw.version === 1) return upgradeExporterConfig(raw, notices);
  // Version 3 added the optional plant facts, version 4 the source http and `observed`,
  // version 5 the site of a plant,
  // version 6 the recipients of warnings and the warning settings of a plant,
  // version 7 a location without angles and the names of the stored weather,
  // version 8 several roofs,
  // version 9 the monthly report.
  if (typeof raw.version === "number" && [2, 3, 4, 5, 6, 7, 8].includes(raw.version))
    return parseStoredConfig({ ...raw, version: CONFIG_VERSION });
  throw new Error(`unsupported config version ${JSON.stringify(raw.version)}`);
}

/** Version 1 was written by solarlog-exporter 2. */
function upgradeExporterConfig(raw: Record<string, unknown>, notices: string[]): StoredConfig {
  if (!isObject(raw.influx)) throw new Error("influx section missing");
  const installations = parseList(raw.installations, "installations", buildInstallation);
  const database = databaseFromInflux(raw.influx, "solarlog-exporter", notices);
  return { version: CONFIG_VERSION, databases: database ? [database] : [], installations, notifications: {} };
}
