/** Typed fetch wrapper for the Solarlog Hub API. */
export type FieldErrors = Record<string, string>;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields: FieldErrors = {},
  ) {
    super(message);
  }
}

let onUnauthorized: (status: 401 | 503) => void = () => {};
export function setUnauthorizedHandler(fn: (status: 401 | 503) => void): void {
  onUnauthorized = fn;
}

async function failure(res: Response, path: string): Promise<ApiError> {
  const d = ((await res.json().catch(() => null)) ?? {}) as { error?: string; fields?: FieldErrors };
  if ((res.status === 401 || res.status === 503) && path !== "/api/login") onUnauthorized(res.status);
  return new ApiError(res.status, d.error ?? `HTTP ${res.status}`, d.fields ?? {});
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  if (!res.ok) throw await failure(res, path);
  return (await res.json().catch(() => null)) as T;
}

/** Saves a file under the name the server gives it. A failure throws and saves nothing. */
export async function download(path: string): Promise<void> {
  const res = await fetch(path, { credentials: "same-origin" });
  if (!res.ok) throw await failure(res, path);
  const name = /filename\*=UTF-8''([^;]+)/.exec(res.headers.get("content-disposition") ?? "")?.[1];
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name ? decodeURIComponent(name) : "export.csv";
  link.click();
  // Some browsers read the file only after the click has returned.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ---- API types (mirror the server responses) ----

/** `read` only looks, `write` may change everything (see src/users.ts). */
export type Role = "read" | "write";
export interface Account {
  name: string;
  role: Role;
}
export interface Session {
  timezone: string;
  user: Account;
}
export interface User extends Account {
  id: string;
  /** `admin`, whose password is ADMIN_PASSWORD. */
  builtIn?: true;
}

export type PublicSource =
  | { type: "ftp"; host: string; port: number; username: string; directory: string; passwordSet: boolean }
  | { type: "local"; directory: string }
  | { type: "http"; url: string };

export interface Roof {
  peakPower: number;
  tilt: number;
  azimuth: number;
}

/** Optional facts about a plant (see src/config/plant.ts). */
export interface Plant {
  peakPower?: number;
  commissionedOn?: string;
  feedInTariff?: number;
  electricityPrice?: number;
  selfConsumption?: number;
  cost?: number;
  latitude?: number;
  longitude?: number;
  tilt?: number;
  azimuth?: number;
  /** Two or more; then `peakPower` is their sum, and `tilt` and `azimuth` are missing. */
  roofs?: Roof[];
}

/** What the Solar-Log knows about a plant (see src/plantInfo.ts). */
export interface PlantInfo {
  peakPower: number | null;
  describedPower: number | null;
  modules: string | null;
  moduleCount: number | null;
  moduleCountEstimated: boolean;
  moduleWatts: number | null;
  inverterText: string | null;
  orientation: string | null;
  commissioning: string | null;
  commissionedOn: string | null;
  site: string | null;
  logger: string | null;
  inverters: {
    name: string;
    type: string | null;
    power: number | null;
    strings: { name: string; power: number | null }[];
  }[];
}

export interface WeatherNames {
  measurement?: string;
  system?: string;
}

/** Hourly weather of a day; radiation in W/m² is the mean of the hour before `time`. */
export interface Weather {
  date: string;
  hours: {
    time: string;
    cloudCover: number | null;
    directRadiation: number | null;
    diffuseRadiation: number | null;
  }[];
  storeError: string | null;
}

export interface Forecast {
  /** Today and tomorrow, in Wh. */
  days: { date: string; energy: number | null }[];
  /** Expected power of today in W. */
  power: [string, number][];
}

/** A hit of the place search (see src/places.ts). */
export interface Place {
  name: string;
  latitude: number;
  longitude: number;
  region: string | null;
}

export interface Installation {
  id: string;
  name: string;
  enabled: boolean;
  intervalSeconds: number;
  source: PublicSource;
  plant?: Plant;
  /** Someone else's plant. */
  observed?: true;
  alerts?: { enabled?: boolean; threshold?: number };
  /** Names of the stored weather, where they differ from the defaults. */
  weather?: WeatherNames;
  warning?: string;
}

/** A file the Solar-Log saved for itself (see src/backups.ts). */
export interface Backup {
  name: string;
  kind: "data" | "config";
  size: number;
  /** yyyy-MM-dd */
  date: string | null;
}

/** A public link (see src/shares.ts). */
export interface Share {
  id: string;
  /** null for all own installations, like the name. */
  installationId: string | null;
  installation: string | null;
  token: string;
  name: string;
  createdAt: string;
  /** Last valid day, or null for an unlimited link. */
  expiresOn: string | null;
  expired: boolean;
}

/** What a public link is for: one installation or a list (see src/http/routes/shares.ts). */
export type PublicLinkInfo = { timezone: string } & (
  { name: string; plants?: undefined } | { plants: { id: string; name: string }[] }
);

export interface DatabaseType {
  type: string;
  label: string;
  fields: {
    key: string;
    label: string;
    kind: "text" | "url" | "secret";
    required: boolean;
    hint?: string;
  }[];
}

export interface Database {
  id: string;
  type: string;
  name: string;
  enabled: boolean;
  /** Without secrets. */
  settings: Record<string, string>;
  /** Keys of the secrets that are stored. */
  secretsSet: string[];
}

export interface DatabaseResult {
  id: string;
  name: string;
  pointsWritten: number;
  lastRecordAt: string | null;
  error: string | null;
}

export interface LastRun {
  startedAt: string;
  finishedAt: string;
  result: "success" | "error";
  error: string | null;
  filesRead: number;
  pointsWritten: number;
  lastRecordAt: string | null;
  databases: DatabaseResult[];
}

/** Result of reading the days with gaps again (see src/import/refill.ts). */
export interface LastRefill {
  startedAt: string;
  finishedAt: string;
  error: string | null;
  filesRead: number;
  filesFailed: number;
  databases: {
    id: string;
    name: string;
    gapDays: number;
    filledDays: number;
    pointsWritten: number;
    error: string | null;
  }[];
}

export interface ImportStatus {
  id: string;
  name: string;
  enabled: boolean;
  /** An import or a refill is running. */
  running: boolean;
  refilling: boolean;
  lastRun: LastRun | null;
  lastSuccessAt: string | null;
  lastRefill: LastRefill | null;
  nextRunAt: string | null;
}

export interface LiveInverter {
  inverter: string;
  group: string;
  time: string;
  pac: number;
  eday: number;
  temperature: number;
}
export interface LiveValues {
  dataTime: string | null;
  /** Newest stored record, however old. */
  lastRecordAt: string | null;
  totalPac: number;
  totalEday: number;
  inverters: LiveInverter[];
}
export interface Series {
  inverter: string;
  group: string;
  points: [string, number][];
}
export interface PowerCurve {
  date: string;
  series: Series[];
}
export interface StringSeries {
  inverter: string;
  group: string;
  string: string;
  /** Time, power in W and voltage in V. */
  points: [string, number, number][];
}
export interface StringCurves {
  date: string;
  series: StringSeries[];
}
export interface DailyYield {
  days: number;
  total: [string, number][];
  series: Series[];
}

/** Yield of a month (yyyy-MM) or year (see src/history.ts). */
export interface PeriodYield {
  period: string;
  energy: number;
  days: number;
  calendarDays: number;
  state: "complete" | "partial" | "running";
}
export interface YieldHistory {
  years: PeriodYield[];
  months: PeriodYield[];
}

export interface Revenue {
  today: number;
  month: number;
  year: number;
  total: number;
  since: string | null;
  incomplete: boolean;
  estimated: boolean;
  payback: { cost: number; share: number; expectedOn: string | null } | null;
}

export interface PeriodSums {
  today: number;
  month: number;
  year: number;
}
/** Sums of all own installations (see src/totals.ts). */
export interface Totals {
  installations: number;
  power: number;
  energy: PeriodSums;
  revenue: (PeriodSums & { installations: number; estimated: boolean }) | null;
  withoutToday: string[];
  failed: { name: string; error: string }[];
}

export interface DayCounts {
  days: number;
  recorded: number;
  interrupted: number;
  yieldOnly: number;
  missing: number;
}
/** What is stored for an installation (see src/coverage.ts). */
export interface Coverage {
  firstRecord: string | null;
  lastRecord: string | null;
  firstYield: string | null;
  since: string | null;
  total: DayCounts;
  months: ({ month: string } & DayCounts)[];
  gaps: { from: string; to: string; days: number; kind: "missing" | "yieldOnly" }[];
  interruptions: { from: string; to: string }[];
}

/** Values in kWh per kWp and day (see src/comparison.ts). */
export interface Comparison {
  days: string[];
  plants: { id: string; name: string; observed: boolean; values: (number | null)[] }[];
  expected: (number | null)[] | null;
  share: number | null;
  normal: number | null;
  errors: string[];
}

/** A warning that is active now (see src/alerts/monitor.ts). */
export interface Alert {
  installationId: string;
  installation: string;
  kind: "yield" | "peers" | "inverter" | "string" | "data";
  text: string;
  since: string;
}
export interface Alerts {
  alerts: Alert[];
  deliveryErrors: { email?: string; pushover?: string };
  /** Why the last monthly report was not delivered. */
  reportError: string | null;
}

export type SmtpSecurity = "starttls" | "tls" | "none";
export interface Notifications {
  email: {
    /** Send warnings. */
    enabled: boolean;
    monthlyReport: boolean;
    host: string;
    port: number;
    security: SmtpSecurity;
    username: string;
    passwordSet: boolean;
    from: string;
    to: string[];
  } | null;
  pushover: { enabled: boolean; tokenSet: boolean; userKeySet: boolean } | null;
}

export type TestResult =
  | { ok: true; message: string; baseVarsFound?: boolean; inverters?: number | null }
  | { ok: false; error: string };
