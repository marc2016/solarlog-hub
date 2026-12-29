import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { AlertMonitor } from "./alerts/monitor.ts";
import { openConfig } from "./config/open.ts";
import type { DatabaseConfig, Installation } from "./config/schema.ts";
import type { ConfigStore } from "./config/store.ts";
import type { Env } from "./env.ts";
import { buildApp, type AppState } from "./http/app.ts";
import { registerAlertRoutes } from "./http/routes/alerts.ts";
import { registerBackupRoutes } from "./http/routes/backups.ts";
import { registerDatabaseRoutes } from "./http/routes/databases.ts";
import { registerInstallationRoutes } from "./http/routes/installations.ts";
import { registerLiveRoutes } from "./http/routes/live.ts";
import { registerPlaceRoutes } from "./http/routes/places.ts";
import { registerPlantInfoRoutes } from "./http/routes/plantInfo.ts";
import { registerShareRoutes } from "./http/routes/shares.ts";
import { registerStatusRoutes } from "./http/routes/status.ts";
import { registerWeatherRoutes } from "./http/routes/weather.ts";
import { runRefill } from "./import/refill.ts";
import { type ImportOptions, runImport } from "./import/runImport.ts";
import { Scheduler } from "./import/scheduler.ts";
import { LiveData } from "./live.ts";
import type { Logger } from "./log.ts";
import { Places } from "./places.ts";
import { PlantInfos } from "./plantInfo.ts";
import { ReferenceData } from "./reference.ts";
import { MonthlyReporter } from "./report/reporter.ts";
import { ShareStore } from "./shares.ts";
import { WeatherData } from "./weather.ts";
import { WeatherRecorder } from "./weatherRecorder.ts";
import { UserStore } from "./users.ts";

export const DEFAULT_WEB_DIR = fileURLToPath(new URL("../web/dist", import.meta.url));

export interface Server {
  app: FastifyInstance;
  store: ConfigStore;
  scheduler: Scheduler;
  /** Stops imports (waiting up to `timeoutMs`) and the HTTP server. */
  shutdown(timeoutMs?: number): Promise<void>;
}

/** Wires configuration, scheduler and HTTP server, and starts listening. */
export async function startServer(
  env: Env,
  processEnv: NodeJS.ProcessEnv,
  logger: Logger,
  webDir = DEFAULT_WEB_DIR,
): Promise<Server> {
  const { store, notices } = await openConfig(env.dataDir, processEnv);
  for (const n of notices) logger.info(n);
  const users = await UserStore.open(env.dataDir);
  const shares = await ShareStore.open(env.dataDir);
  if (!env.adminPassword)
    logger.warn("ADMIN_PASSWORD is not set: the web UI and API are locked. Imports keep running.");

  const live = new LiveData(env.timezone);
  const plantInfos = new PlantInfos();
  /** Runs an import or a refill; the UI shows the new data at once. */
  const andShow =
    <T>(run: (i: Installation, d: DatabaseConfig[], opts: ImportOptions) => Promise<T>) =>
    async (installation: Installation, databases: DatabaseConfig[], log: Logger, signal: AbortSignal) => {
      try {
        return await run(installation, databases, {
          zone: env.timezone,
          logger: log,
          signal,
          onPlantInfo: (info) => plantInfos.set(installation.id, info),
        });
      } finally {
        live.invalidate(installation.name);
      }
    };
  const scheduler = new Scheduler(store, andShow(runImport), andShow(runRefill), logger);
  const reference = new ReferenceData(env.timezone);
  const monitor = await AlertMonitor.open(env.dataDir, {
    store,
    live,
    reference,
    status: (id) => scheduler.status(id),
    zone: env.timezone,
    logger,
  });
  const reporter = await MonthlyReporter.open(env.dataDir, {
    store,
    live,
    monitor,
    zone: env.timezone,
    logger,
  });
  const weather = new WeatherData();
  const recorder = new WeatherRecorder({ store, weather, logger });
  const state: AppState = { shuttingDown: false };
  const app = await buildApp(
    {
      logger,
      adminPassword: env.adminPassword,
      users,
      trustProxy: env.trustProxy,
      timezone: env.timezone,
      webDir,
      routes: (a) => {
        registerInstallationRoutes(a, { store });
        registerDatabaseRoutes(a, { store });
        registerStatusRoutes(a, scheduler);
        registerBackupRoutes(a, { store, timezone: env.timezone, logger });
        registerLiveRoutes(a, store, live, reference);
        registerPlantInfoRoutes(a, store, plantInfos);
        registerShareRoutes(a, { store, shares, live, timezone: env.timezone });
        registerWeatherRoutes(a, { store, live, weather, recorder });
        registerPlaceRoutes(a, new Places());
        registerAlertRoutes(a, { store, monitor, reporter });
      },
    },
    state,
  );
  await app.listen({ host: "0.0.0.0", port: env.httpPort });
  scheduler.start();
  monitor.start();
  reporter.start();
  recorder.start();
  logger.info(`${store.installations.length} installation(s) configured; web UI on port ${env.httpPort}`);

  let stopping: Promise<void> | undefined;
  const shutdown = (timeoutMs = 30_000) =>
    (stopping ??= (async () => {
      state.shuttingDown = true;
      logger.info("Shutting down");
      const closing = app.close(); // stop accepting connections
      const checked = Promise.all([monitor, reporter, recorder].map((service) => service.stop(timeoutMs)));
      const finished = await scheduler.stop(timeoutMs);
      if (!finished) logger.warn(`Imports still running after ${timeoutMs / 1000} s, exiting anyway`);
      await checked;
      await closing;
    })());

  return { app, store, scheduler, shutdown };
}
