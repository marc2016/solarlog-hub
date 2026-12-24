import { DateTime } from "luxon";
import type { DatabaseConfig, Installation } from "./config/schema.ts";
import type { ConfigStore } from "./config/store.ts";
import { getDriver } from "./database/registry.ts";
import type { Logger } from "./log.ts";
import { MEASUREMENT_WEATHER, weatherPoints, type PointData } from "./model.ts";
import { locationOf, RECENT_DAYS, type WeatherData } from "./weather.ts";

const INTERVAL_MS = 3_600_000;
/** The first import comes first. */
const FIRST_RUN_MS = 60_000;

export interface RecorderOptions {
  store: ConfigStore;
  weather: WeatherData;
  logger: Logger;
  now?: () => DateTime;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Writes the weather of the plants to the databases once an hour (specs/weather). */
export class WeatherRecorder {
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private again = false;
  private stopped = false;
  /** Series whose last RECENT_DAYS were written since the start. */
  private readonly complete = new Set<string>();
  private readonly errors = new Map<string, string>();
  private readonly now: () => DateTime;
  private readonly changed = () => void this.run();

  constructor(private readonly o: RecorderOptions) {
    this.now = o.now ?? (() => DateTime.now());
  }

  start(): void {
    this.o.store.on("installationAdded", this.changed);
    this.o.store.on("installationUpdated", this.changed);
    this.schedule(FIRST_RUN_MS);
  }

  /** Waits up to `timeoutMs` for a running write. */
  async stop(timeoutMs = 30_000): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    this.o.store.off("installationAdded", this.changed);
    this.o.store.off("installationUpdated", this.changed);
    if (!this.running) return;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([this.running, new Promise((r) => (timer = setTimeout(r, timeoutMs)))]);
    clearTimeout(timer);
  }

  /** Why the weather of an installation was not stored the last time. */
  error(installationId: string): string | null {
    return this.errors.get(installationId) ?? null;
  }

  /** Writes the weather of all installations; asked again meanwhile, it does so once more. Never rejects. */
  run(): Promise<void> {
    this.again = true;
    return (this.running ??= this.runAll().finally(() => (this.running = undefined)));
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      void this.run().then(() => this.schedule(INTERVAL_MS));
    }, delayMs);
    this.timer.unref();
  }

  private async runAll(): Promise<void> {
    while (this.again && !this.stopped) {
      this.again = false;
      this.errors.clear();
      const databases = this.o.store.databases.filter((d) => d.enabled);
      for (const installation of this.o.store.installations) {
        if (this.stopped) return;
        if (installation.enabled) await this.record(installation, databases);
      }
    }
  }

  private async record(installation: Installation, databases: DatabaseConfig[]): Promise<void> {
    const location = locationOf(installation.plant);
    if (!location) return;
    const measurement = installation.weather?.measurement ?? MEASUREMENT_WEATHER;
    const system = installation.weather?.system ?? installation.name;
    const failures: string[] = [];
    for (const database of databases) {
      const series = JSON.stringify([database.id, database.settings, location, measurement, system]);
      try {
        const now = this.now().toUTC();
        const days = this.complete.has(series) ? 1 : RECENT_DAYS;
        const start = now.startOf("day").minus({ days });
        const hours = await this.o.weather.hours(location, start, now.plus({ milliseconds: 1 }));
        await write(database, weatherPoints(hours, measurement, system));
        this.complete.add(series);
      } catch (err) {
        this.complete.delete(series);
        failures.push(`${database.name}: ${errorMessage(err)}`);
      }
    }
    if (failures.length === 0) return;
    this.errors.set(installation.id, failures.join("; "));
    this.o.logger
      .child({ installation: installation.name })
      .warn(`Weather was not stored: ${failures.join("; ")}`);
  }
}

async function write(config: DatabaseConfig, points: PointData[]): Promise<void> {
  const database = getDriver(config.type).open(config.settings);
  try {
    await database.write(points);
  } finally {
    await database.close().catch(() => undefined);
  }
}
