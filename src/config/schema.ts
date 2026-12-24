import { findDriver } from "../database/registry.ts";
import type { DatabaseDriver, DatabaseSettings } from "../database/types.ts";
import { buildAlertSettings, type AlertSettings } from "./alerts.ts";
import { buildNotifications, type Notifications } from "./notifications.ts";
import { buildPlant, type Plant } from "./plant.ts";
import { isObject, type FieldErrors } from "./validation.ts";
import { buildWeather, type WeatherSettings } from "./weather.ts";

export { isObject, type FieldErrors };

/**
 * Stored configuration: installations and databases, with validation that
 * reports errors per field (messages in German for the UI).
 */
export interface FtpSourceConfig {
  type: "ftp";
  host: string;
  port: number;
  username: string;
  password: string;
  directory: string;
}
export interface LocalSourceConfig {
  type: "local";
  directory: string;
}
/** A Solar-Log web page, for plants without FTP access. */
export interface HttpSourceConfig {
  type: "http";
  /** Address of the folder with base_vars.js, ends with a slash. */
  url: string;
}
export type SourceConfig = FtpSourceConfig | LocalSourceConfig | HttpSourceConfig;

export interface Installation {
  id: string;
  name: string;
  enabled: boolean;
  intervalSeconds: number;
  source: SourceConfig;
  plant?: Plant;
  /** Someone else's plant, shown apart from the own ones. Only stored when true. */
  observed?: true;
  alerts?: AlertSettings;
  weather?: WeatherSettings;
}

/** One place the data is written to. `settings` holds the fields its driver describes. */
export interface DatabaseConfig {
  id: string;
  type: string;
  name: string;
  enabled: boolean;
  settings: DatabaseSettings;
}

export const CONFIG_VERSION = 7;

export interface StoredConfig {
  version: typeof CONFIG_VERSION;
  /** Live values are read from the first enabled one. */
  databases: DatabaseConfig[];
  installations: Installation[];
  notifications: Notifications;
}

export const DEFAULT_INTERVAL = 600;
export const MIN_INTERVAL = 60;
export const MAX_INTERVAL = 86_400;
export const MAX_NAME_LENGTH = 64;

export class ValidationError extends Error {
  override name = "ValidationError";
  constructor(readonly fields: FieldErrors) {
    super(
      `Invalid input: ${Object.entries(fields)
        .map(([k, v]) => `${k}: ${v}`)
        .join("; ")}`,
    );
  }
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

function buildName(
  input: unknown,
  existing: string | undefined,
  others: { name: string }[],
  errors: FieldErrors,
): string {
  const name = ((input === undefined ? existing : str(input)) ?? "").trim();
  if (!name) errors.name = "Name ist erforderlich";
  else if (name.length > MAX_NAME_LENGTH)
    errors.name = `Name darf höchstens ${MAX_NAME_LENGTH} Zeichen haben`;
  else if (others.some((o) => o.name.toLowerCase() === name.toLowerCase()))
    errors.name = "Name wird bereits verwendet";
  return name;
}

function buildFlag(
  key: string,
  input: unknown,
  existing: boolean | undefined,
  fallback: boolean,
  errors: FieldErrors,
): boolean {
  if (input === undefined) return existing ?? fallback;
  if (typeof input !== "boolean") {
    errors[key] = "Muss ja oder nein sein";
    return false;
  }
  return input;
}

/** Input for creating/updating an installation. Secrets: undefined = keep, "" = clear. */
export interface InstallationInput {
  name?: unknown;
  enabled?: unknown;
  intervalSeconds?: unknown;
  source?: unknown;
  /** Left out = keep, otherwise replaces all plant facts. */
  plant?: unknown;
  observed?: unknown;
  /** Left out = keep. */
  alerts?: unknown;
  /** Left out = keep. */
  weather?: unknown;
}

/**
 * Validates `input` and merges it over `existing` (for updates). `others` are the
 * other installations, for the unique-name check.
 */
export function buildInstallation(
  input: unknown,
  existing: Installation | undefined,
  others: Installation[],
  id: string,
): Installation {
  const errors: FieldErrors = {};
  const data = isObject(input) ? input : {};
  if (!isObject(input)) errors._ = "Ungültige Daten";

  const name = buildName(data.name, existing?.name, others, errors);
  const enabled = buildFlag("enabled", data.enabled, existing?.enabled, true, errors);

  // interval
  let intervalSeconds = existing?.intervalSeconds ?? DEFAULT_INTERVAL;
  if (data.intervalSeconds !== undefined && data.intervalSeconds !== null && data.intervalSeconds !== "") {
    const n = typeof data.intervalSeconds === "string" ? Number(data.intervalSeconds) : data.intervalSeconds;
    if (typeof n !== "number" || !Number.isInteger(n) || n < MIN_INTERVAL || n > MAX_INTERVAL) {
      errors.intervalSeconds = `Intervall muss eine ganze Zahl zwischen ${MIN_INTERVAL} und ${MAX_INTERVAL} Sekunden sein`;
    } else intervalSeconds = n;
  }

  const source = buildSource(data.source, existing?.source, errors);
  const observed = buildFlag("observed", data.observed, existing?.observed, false, errors);
  const plant = buildPlant(data.plant, existing?.plant, errors);
  const alerts = buildAlertSettings(data.alerts, existing?.alerts, errors);
  const weather = buildWeather(data.weather, existing?.weather, errors);

  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return {
    id,
    name,
    enabled,
    intervalSeconds,
    source: source!,
    ...(plant && { plant }),
    ...(observed && { observed }),
    ...(alerts && { alerts }),
    ...(weather && { weather }),
  };
}

function buildSource(
  input: unknown,
  existing: SourceConfig | undefined,
  errors: FieldErrors,
): SourceConfig | undefined {
  if (input === undefined && existing) return existing;
  if (!isObject(input)) {
    errors["source.type"] = "Quelle ist erforderlich";
    return undefined;
  }
  const type = input.type ?? existing?.type;
  const prevFtp = existing?.type === "ftp" ? existing : undefined;
  const pick = (key: string, prev: string | undefined): string => {
    const v = input[key];
    if (v === undefined) return prev ?? "";
    if (typeof v !== "string") {
      errors[`source.${key}`] = "Muss Text sein";
      return "";
    }
    return v;
  };

  if (type === "local") {
    const directory = pick("directory", existing?.type === "http" ? "" : existing?.directory).trim();
    if (!directory) errors["source.directory"] = "Verzeichnis ist erforderlich";
    return { type: "local", directory };
  }
  if (type === "ftp") {
    const host = pick("host", prevFtp?.host).trim();
    if (!host) errors["source.host"] = "Host ist erforderlich";
    else if (/[\s/]/.test(host))
      errors["source.host"] = "Host ohne Protokoll und Pfad angeben, z. B. 192.168.1.10";
    let port = prevFtp?.port ?? 21;
    if (input.port !== undefined && input.port !== null && input.port !== "") {
      const n = typeof input.port === "string" ? Number(input.port) : input.port;
      if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 65535)
        errors["source.port"] = "Port muss zwischen 1 und 65535 liegen";
      else port = n;
    }
    const username = pick("username", prevFtp?.username).trim();
    // Secret: undefined keeps the stored value, "" clears it.
    const password = pick("password", prevFtp?.password);
    const directory = pick("directory", prevFtp?.directory ?? "/").trim() || "/";
    return { type: "ftp", host, port, username, password, directory };
  }
  if (type === "http") {
    const url = pick("url", existing?.type === "http" ? existing.url : undefined).trim();
    return { type: "http", url: folderUrl(url, (message) => (errors["source.url"] = message)) };
  }
  errors["source.type"] = "Quelle muss ftp, http oder local sein";
  return undefined;
}

/**
 * Validates a database against its driver's field description and merges it over
 * `existing` (for updates). Secrets: left out = keep, "" = clear.
 */
export function buildDatabase(
  input: unknown,
  existing: DatabaseConfig | undefined,
  others: DatabaseConfig[],
  id: string,
): DatabaseConfig {
  const errors: FieldErrors = {};
  const data = isObject(input) ? input : {};
  if (!isObject(input)) errors._ = "Ungültige Daten";

  const type = str(data.type) ?? existing?.type ?? "";
  const driver = findDriver(type);
  if (!driver) errors.type = "Unbekannter Datenbanktyp";
  else if (existing && existing.type !== type) errors.type = "Der Typ lässt sich nicht ändern";

  const name = buildName(data.name, existing?.name, others, errors);
  const enabled = buildFlag("enabled", data.enabled, existing?.enabled, true, errors);
  const settings = driver ? buildSettings(driver, data.settings, existing?.settings, errors) : {};

  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return { id, type, name, enabled, settings };
}

function buildSettings(
  driver: DatabaseDriver,
  input: unknown,
  existing: DatabaseSettings | undefined,
  errors: FieldErrors,
): DatabaseSettings {
  const data = isObject(input) ? input : {};
  const settings: DatabaseSettings = {};
  for (const field of driver.fields) {
    const error = (message: string) => (errors[`settings.${field.key}`] = message);
    const raw = data[field.key] ?? existing?.[field.key] ?? "";
    if (typeof raw !== "string") {
      error("Muss Text sein");
      continue;
    }
    let value = raw;
    if (field.kind !== "secret") value = value.trim();
    if (field.kind === "url") value = value.replace(/\/+$/, "");
    if (!value && field.required) error(`${field.label} ist erforderlich`);
    else if (value && field.kind === "url" && !isHttpUrl(value))
      error("URL muss mit http:// oder https:// beginnen");
    settings[field.key] = value;
  }
  return settings;
}

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return (u.protocol === "http:" || u.protocol === "https:") && Boolean(u.hostname);
  } catch {
    return false;
  }
}

/** The folder of a page address: "http://host/solar/index.html?x=1" -> "http://host/solar/". */
function folderUrl(value: string, error: (message: string) => void): string {
  if (!value) error("Adresse ist erforderlich");
  else if (!isHttpUrl(value)) error("Adresse muss mit http:// oder https:// beginnen");
  else {
    const url = new URL(value);
    // They would show up in the UI, in logs and in messages.
    if (url.username || url.password) error("Adresse ohne Benutzer und Passwort angeben");
    const last = url.pathname.split("/").at(-1)!;
    const path = last.includes(".") ? url.pathname.slice(0, -last.length) : url.pathname;
    return url.origin + (path.endsWith("/") ? path : `${path}/`);
  }
  return value;
}

/** Validates the entries of a stored list with `build`; throws with the position of the first bad one. */
export function parseList<T extends { id: string }>(
  raw: unknown,
  what: string,
  build: (entry: unknown, existing: undefined, others: T[], id: string) => T,
): T[] {
  if (!Array.isArray(raw)) throw new Error(`${what} must be an array`);
  const result: T[] = [];
  raw.forEach((entry: unknown, i) => {
    if (!isObject(entry) || typeof entry.id !== "string" || !entry.id)
      throw new Error(`${what}[${i}].id missing`);
    try {
      result.push(build(entry, undefined, result, entry.id));
    } catch (err) {
      const detail = err instanceof ValidationError ? JSON.stringify(err.fields) : String(err);
      throw new Error(`${what}[${i}] is invalid: ${detail}`, { cause: err });
    }
  });
  return result;
}

/** Validates the recipients of warnings and merges them over `existing`; see `buildNotifications`. */
export function parseNotifications(input: unknown, existing: Notifications = {}): Notifications {
  const errors: FieldErrors = {};
  const notifications = buildNotifications(input, existing, errors);
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return notifications;
}

/** Strict check of a loaded config file. Throws with a description of the first problem. */
export function parseStoredConfig(raw: unknown): StoredConfig {
  if (!isObject(raw)) throw new Error("config must be a JSON object");
  if (raw.version !== CONFIG_VERSION)
    throw new Error(`unsupported config version ${JSON.stringify(raw.version)}`);
  return {
    version: CONFIG_VERSION,
    databases: parseList(raw.databases, "databases", buildDatabase),
    installations: parseList(raw.installations, "installations", buildInstallation),
    notifications: parseNotifications(raw.notifications ?? {}),
  };
}
