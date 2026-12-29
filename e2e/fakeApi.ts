import type { Page, Route } from "@playwright/test";

/** In-browser stub of the Solarlog Hub API, so UI tests control every response. */
export interface FakeInstallation {
  id: string;
  name: string;
  enabled: boolean;
  intervalSeconds: number;
  source: Record<string, unknown>;
  plant?: Record<string, unknown>;
  observed?: boolean;
}

export interface FakeDatabase {
  id: string;
  type: string;
  name: string;
  enabled: boolean;
  settings: Record<string, string>;
  secretsSet: string[];
}

export interface FakeShare {
  id: string;
  installationId: string | null;
  installation: string | null;
  token: string;
  name: string;
  createdAt: string;
  expiresOn: string | null;
  expired: boolean;
}

/** A second type with other fields shows that the form follows the description. */
const DATABASE_TYPES = [
  {
    type: "influxdb2",
    label: "InfluxDB 2",
    fields: [
      { key: "url", label: "URL", kind: "url", required: true },
      { key: "org", label: "Organisation", kind: "text", required: true },
      { key: "bucket", label: "Bucket", kind: "text", required: true },
      { key: "token", label: "API-Token", kind: "secret", required: false },
    ],
  },
  {
    type: "other",
    label: "Andere Datenbank",
    fields: [
      { key: "server", label: "Server", kind: "text", required: true },
      { key: "password", label: "Kennwort", kind: "secret", required: false },
    ],
  },
];

const NO_COVERAGE = {
  firstRecord: null,
  lastRecord: null,
  firstYield: null,
  since: null,
  total: { days: 0, recorded: 0, interrupted: 0, yieldOnly: 0, missing: 0 },
  months: [],
  gaps: [],
  interruptions: [],
};

type Handler = (route: Route, body: unknown) => unknown | Promise<unknown>;

export class FakeApi {
  /** Who is logged in. */
  user: { name: string; role: "read" | "write" } = { name: "admin", role: "write" };
  installations: FakeInstallation[] = [];
  databases: FakeDatabase[] = [
    {
      id: "db-1",
      type: "influxdb2",
      name: "InfluxDB",
      enabled: true,
      settings: { url: "http://influxdb:8086", org: "home", bucket: "solar" },
      secretsSet: ["token"],
    },
  ];
  status: Record<string, unknown> = {};
  live: Record<string, unknown> = {};
  power: Record<string, unknown> = {};
  strings: Record<string, unknown> = {};
  yieldData: Record<string, unknown> = {};
  history: Record<string, unknown> = {};
  revenue: Record<string, unknown> = {};
  totals: Record<string, unknown> = {
    installations: 0,
    power: 0,
    energy: { today: 0, month: 0, year: 0 },
    revenue: null,
    withoutToday: [],
    failed: [],
  };
  comparison: Record<string, unknown> = {};
  coverage: Record<string, unknown> = {};
  plantInfo: Record<string, unknown> = {};
  backups: Record<string, unknown[]> = {};
  weather: Record<string, unknown> = {};
  forecast: Record<string, unknown> = {};
  alerts: {
    alerts: Record<string, unknown>[];
    deliveryErrors: Record<string, string>;
    reportError: string | null;
  } = {
    alerts: [],
    deliveryErrors: {},
    reportError: null,
  };
  /** Public links. */
  shares: FakeShare[] = [];
  /** Answers for visitors of a link by token and path below it. */
  publicPlants: Record<string, Record<string, unknown>> = {};
  notifications: Record<string, unknown> = { email: null, pushover: null };
  /** Hits of the place search. */
  places: Record<string, unknown>[] = [];
  /** Federal state of every location. */
  region: string | null = "DE-NW";
  /** Requested map tiles and aerial images, by host. */
  tiles: URL[] = [];
  /** Hosts whose images fail. */
  brokenTiles = new Set<string>();
  calls: { method: string; path: string; body: unknown }[] = [];
  private overrides = new Map<string, Handler>();

  /** Replace the answer for "METHOD /path" (path without query). */
  on(key: string, handler: Handler): void {
    this.overrides.set(key, handler);
  }

  addInstallation(i: Partial<FakeInstallation> & { name: string }): FakeInstallation {
    const inst: FakeInstallation = {
      id: i.id ?? `id-${this.installations.length + 1}`,
      enabled: true,
      intervalSeconds: 600,
      source: {
        type: "ftp",
        host: "192.168.1.10",
        port: 21,
        username: "solar",
        directory: "/",
        passwordSet: true,
      },
      ...i,
    };
    this.installations.push(inst);
    this.status[inst.id] = {
      id: inst.id,
      name: inst.name,
      enabled: inst.enabled,
      running: false,
      refilling: false,
      lastRun: null,
      lastSuccessAt: null,
      lastRefill: null,
      nextRunAt: new Date(Date.now() + 300_000).toISOString(),
    };
    this.live[inst.id] = { dataTime: null, lastRecordAt: null, totalPac: 0, totalEday: 0, inverters: [] };
    return inst;
  }

  share(inst: FakeInstallation | null, extra: Partial<FakeShare> = {}): FakeShare {
    const n = this.shares.length + 1;
    return {
      id: `share-${n}`,
      installationId: inst?.id ?? null,
      installation: inst?.name ?? null,
      token: `token-${n}`,
      name: "",
      createdAt: new Date().toISOString(),
      expiresOn: null,
      expired: false,
      ...extra,
    };
  }

  count(method: string, path: string): number {
    return this.calls.filter((c) => c.method === method && c.path === path).length;
  }

  async install(page: Page): Promise<void> {
    // Tests never load real map images.
    await page.route(/^https:\/\//, (route) => {
      const url = new URL(route.request().url());
      this.tiles.push(url);
      if (this.brokenTiles.has(url.host)) return route.abort();
      const color = url.search ? "#8a9a7b" : "#e8e4dc";
      return route.fulfill({
        contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="${color}" stroke="#777"/></svg>`,
      });
    });
    await page.route("**/api/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const method = req.method();
      const path = url.pathname;
      let body: unknown;
      try {
        body = req.postDataJSON();
      } catch {
        // no JSON body
      }
      this.calls.push({ method, path, body });
      const override = this.overrides.get(`${method} ${path}`);
      if (override) {
        const result = await override(route, body);
        if (result !== undefined) await route.fulfill({ json: result });
        return;
      }
      const result = this.handle(method, path, url, body);
      if (result === undefined) await route.fulfill({ status: 404, json: { error: "Nicht gefunden" } });
      else if (result === null) await route.fulfill({ status: 204 });
      else await route.fulfill({ json: result });
    });
  }

  private handleDatabase(method: string, path: string, body: unknown): unknown {
    const id = path.split("/")[3];
    if (!id && method === "GET") return this.databases;
    if (method === "DELETE") {
      this.databases = this.databases.filter((d) => d.id !== id);
      return null;
    }
    const existing = this.databases.find((d) => d.id === id);
    if (method === "GET") return existing;
    const b = body as Omit<FakeDatabase, "id" | "secretsSet">;
    const secret = (key: string) => key === "token" || key === "password";
    const entries = Object.entries(b.settings);
    const database: FakeDatabase = {
      id: existing?.id ?? `db-${this.databases.length + 1}`,
      type: b.type,
      name: b.name,
      enabled: b.enabled,
      settings: Object.fromEntries(entries.filter(([k]) => !secret(k))),
      secretsSet: [
        ...(existing?.secretsSet ?? []),
        ...entries.filter(([k, v]) => secret(k) && v).map(([k]) => k),
      ],
    };
    this.databases = existing
      ? this.databases.map((d) => (d.id === id ? database : d))
      : [...this.databases, database];
    return database;
  }

  private handle(method: string, path: string, url: URL, body: unknown): unknown {
    if (path === "/api/session") return { authenticated: true, timezone: "Europe/Berlin", user: this.user };
    if (path === "/api/logout") return null;
    if (path === "/api/status") return this.status;
    if (path === "/api/totals") return this.totals;
    if (path === "/api/alerts") return this.alerts;
    if (path === "/api/notifications") return this.notifications;
    if (path === "/api/database-types") return DATABASE_TYPES;
    if (path.startsWith("/api/databases")) return this.handleDatabase(method, path, body);
    if (path.startsWith("/api/public/")) {
      const [token, ...sub] = path.split("/").slice(3) as [string, ...string[]];
      return this.publicPlants[token]?.[sub.join("/")];
    }
    if (path === "/api/users") return [{ id: "admin", name: "admin", role: "write", builtIn: true }];
    if (path === "/api/shares") {
      if (method === "GET") return this.shares;
      const { installationId, name, expiresOn } = body as FakeShare;
      const inst = this.installations.find((i) => i.id === installationId) ?? null;
      const share = this.share(inst, { name, expiresOn });
      this.shares.push(share);
      return share;
    }
    if (path.startsWith("/api/shares/")) {
      this.shares = this.shares.filter((s) => s.id !== path.split("/")[3]);
      return null;
    }
    if (path === "/api/installations") {
      if (method === "POST") {
        const b = body as FakeInstallation;
        return this.addInstallation({
          name: b.name,
          enabled: b.enabled,
          source: b.source,
          observed: b.observed,
        });
      }
      return this.installations;
    }
    if (path === "/api/places") return { places: this.places };
    if (path === "/api/places/region") return { region: this.region };
    const m = /^\/api\/installations\/([^/]+)(?:\/([\w-]+))?$/.exec(path);
    if (!m) return undefined;
    const [, id, sub] = m as unknown as [string, string, string | undefined];
    const inst = this.installations.find((i) => i.id === id);
    if (!inst) return undefined;
    switch (sub) {
      case undefined:
        if (method === "DELETE") {
          this.installations = this.installations.filter((i) => i.id !== id);
          return null;
        }
        if (method === "PUT") Object.assign(inst, { name: (body as { name: string }).name });
        return inst;
      case "location":
        inst.plant = { ...inst.plant, ...(body as Record<string, number>) };
        return inst;
      case "status":
        return this.status[id];
      case "live":
        return this.live[id];
      case "power":
        return (
          this.power[`${id}|${url.searchParams.get("date")}`] ?? {
            date: url.searchParams.get("date"),
            series: [],
          }
        );
      case "strings":
        return this.strings[id] ?? { date: url.searchParams.get("date"), series: [] };
      case "yield":
        return this.yieldData[id] ?? { days: 30, total: [], series: [] };
      case "history":
        return this.history[id] ?? { years: [], months: [] };
      case "comparison":
        return { comparison: this.comparison[id] ?? null };
      case "coverage":
        return this.coverage[id] ?? NO_COVERAGE;
      case "plant-info":
        return { info: this.plantInfo[id] ?? null };
      case "backups":
        return this.backups[id] ?? [];
      case "weather":
        return { weather: this.weather[id] ?? null };
      case "forecast":
        return { forecast: this.forecast[id] ?? null };
      case "revenue":
        return { revenue: this.revenue[id] ?? null };
      default:
        return undefined;
    }
  }
}

/** Today's date (yyyy-MM-dd) in Europe/Berlin. */
export const todayBerlin = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
