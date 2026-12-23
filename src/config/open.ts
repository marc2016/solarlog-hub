import { randomUUID } from "node:crypto";
import { buildInstallation, type DatabaseConfig, type Installation } from "./schema.ts";
import { ConfigStore } from "./store.ts";
import { databaseFromInflux, describeError } from "./upgrade.ts";

/** Variables of the Python version (and InfluxDB defaults in compose files). */
export const LEGACY_ENV_VARS = [
  "SOLAR_LOG_NAME",
  "FTP_HOST",
  "FTP_USERNAME",
  "FTP_PASSWORD",
  "FTP_DIRECTORY",
  "DIRECTORY",
  "INFLUXDB_HOST",
  "INFLUXDB_PORT",
  "INFLUXDB_ORG",
  "INFLUXDB_BUCKET",
  "INFLUXDB_TOKEN",
] as const;

export interface OpenResult {
  store: ConfigStore;
  /** Human-readable messages to log (never contain secrets). */
  notices: string[];
}

const val = (env: NodeJS.ProcessEnv, key: string) => env[key]?.trim() || "";

export function installationFromEnv(env: NodeJS.ProcessEnv): Installation | undefined {
  const name = val(env, "SOLAR_LOG_NAME") || "PV-Anlage";
  const host = val(env, "FTP_HOST");
  const ftpDirectory = val(env, "FTP_DIRECTORY");
  const directory = val(env, "DIRECTORY");
  let source: unknown;
  if (host && ftpDirectory) {
    source = {
      type: "ftp",
      host,
      username: val(env, "FTP_USERNAME"),
      password: env.FTP_PASSWORD ?? "",
      directory: ftpDirectory,
    };
  } else if (directory) {
    source = { type: "local", directory };
  } else return undefined;
  return buildInstallation({ name, source }, undefined, [], randomUUID());
}

export function databaseFromEnv(env: NodeJS.ProcessEnv, notices: string[]): DatabaseConfig | undefined {
  let url = val(env, "INFLUXDB_HOST").replace(/\/+$/, "");
  if (url) {
    if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
    if (!/:\d+$/.test(url)) url += `:${val(env, "INFLUXDB_PORT") || "8086"}`;
  }
  const influx = {
    url,
    org: val(env, "INFLUXDB_ORG"),
    bucket: val(env, "INFLUXDB_BUCKET"),
    token: env.INFLUXDB_TOKEN ?? "",
  };
  return databaseFromInflux(influx, "environment variables", notices);
}

/**
 * Opens the config store. Without a config file, the initial configuration is built
 * once from environment variables; afterwards they are ignored.
 */
export async function openConfig(dataDir: string, env: NodeJS.ProcessEnv): Promise<OpenResult> {
  const notices: string[] = [];
  if (await ConfigStore.exists(dataDir)) {
    const store = await ConfigStore.load(dataDir, notices);
    const set = LEGACY_ENV_VARS.filter((k) => env[k]);
    if (set.length > 0) {
      notices.push(
        `Ignoring environment variables ${set.join(", ")}: the configuration in ${store.path} is used. Change settings in the web UI.`,
      );
    }
    return { store, notices };
  }

  let installation: Installation | undefined;
  try {
    installation = installationFromEnv(env);
    if (installation) notices.push(`Created installation "${installation.name}" from environment variables.`);
  } catch (err) {
    notices.push(`Could not create an installation from environment variables: ${describeError(err)}`);
  }
  const database = databaseFromEnv(env, notices);
  if (database)
    notices.push(
      `Created database "${database.name}" (${database.settings.url}) from environment variables.`,
    );
  const store = await ConfigStore.create(dataDir, {
    databases: database ? [database] : [],
    installations: installation ? [installation] : [],
  });
  notices.push(`Created ${store.path}.`);
  return { store, notices };
}
