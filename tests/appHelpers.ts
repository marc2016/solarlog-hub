import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from "fastify";
import { ConfigStore } from "../src/config/store.ts";
import { buildApp } from "../src/http/app.ts";
import { registerDatabaseRoutes } from "../src/http/routes/databases.ts";
import { registerInstallationRoutes } from "../src/http/routes/installations.ts";
import { registerStatusRoutes } from "../src/http/routes/status.ts";
import type { ImportResult } from "../src/import/runImport.ts";
import type { RefillResult } from "../src/import/refill.ts";
import { Scheduler, type RunImport, type RunRefill } from "../src/import/scheduler.ts";
import { createLogger } from "../src/log.ts";
import { UserStore } from "../src/users.ts";

export const silentLogger = createLogger(false, { write: () => true } as never);

/** What runImport returns for one database that took all points. */
export const importResult = (filesRead = 0, pointsWritten = 0): ImportResult => ({
  filesRead,
  databases: [{ id: "db", name: "DB", pointsWritten, lastRecordAt: "2021-03-01T13:00:00.000Z", error: null }],
});

/** What runRefill returns for one database with 3 days with gaps. */
export const refillResult = (filledDays = 1): RefillResult => ({
  filesRead: 2,
  filesFailed: 0,
  databases: [{ id: "db", name: "DB", gapDays: 3, filledDays, pointsWritten: 100, error: null }],
});

export const influxInput = (url: string, extra: Record<string, string> = {}) => ({
  type: "influxdb2",
  name: "InfluxDB",
  settings: { url, org: "home", bucket: "solar", token: "t", ...extra },
});

export interface TestApp {
  app: FastifyInstance;
  store: ConfigStore;
  dataDir: string;
  scheduler: Scheduler;
  /** inject with session cookie and same-origin headers */
  api: (opts: InjectOptions) => Promise<LightMyRequestResponse>;
  close: () => Promise<void>;
}

export async function startTestApp(
  runImport: RunImport,
  extraRoutes?: (app: FastifyInstance, store: ConfigStore) => void,
  runRefill: RunRefill = async () => refillResult(),
): Promise<TestApp> {
  const dataDir = mkdtempSync(join(tmpdir(), "sl-app-"));
  const store = await ConfigStore.create(dataDir);
  const scheduler = new Scheduler(store, runImport, runRefill, silentLogger);
  scheduler.start();
  const users = await UserStore.open(dataDir);
  const app = await buildApp({
    logger: silentLogger,
    adminPassword: "pw",
    users,
    routes: (a) => {
      registerInstallationRoutes(a, { store, testTimeoutMs: 3000 });
      registerDatabaseRoutes(a, { store, testTimeoutMs: 3000 });
      registerStatusRoutes(a, scheduler);
      extraRoutes?.(a, store);
    },
  });
  const headers = { host: "localhost:8080", origin: "http://localhost:8080" };
  const login = await app.inject({ method: "POST", url: "/api/login", headers, payload: { password: "pw" } });
  const sid = login.cookies.find((c) => c.name === "sid")!.value;
  const api = (opts: InjectOptions) =>
    app.inject({ ...opts, headers: { ...headers, cookie: `sid=${sid}`, ...(opts.headers ?? {}) } });
  return {
    app,
    store,
    dataDir,
    scheduler,
    api,
    close: async () => {
      await scheduler.stop(0);
      await app.close();
    },
  };
}
