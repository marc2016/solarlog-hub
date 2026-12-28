import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DateTime } from "luxon";
import { createSend, RejectedRecipients, type Send } from "../alerts/channels.ts";
import type { AlertMonitor } from "../alerts/monitor.ts";
import { alertSettings } from "../config/alerts.ts";
import type { Notifications } from "../config/notifications.ts";
import { writeAtomically, type ConfigStore } from "../config/store.ts";
import { isObject } from "../config/validation.ts";
import { liveDatabase, type LiveData } from "../live.ts";
import type { Logger } from "../log.ts";
import { composeReport } from "./compose.ts";
import { reportPlant, type MonthlyReport } from "./report.ts";

export const REPORT_FILE = "report.json";
const STATE_VERSION = 1;

const CHECK_INTERVAL_MS = 3_600_000;
/** Leaves the first imports and the first warning check time to finish. */
const FIRST_CHECK_MS = 4 * 60_000;
/** By then the Solar-Log has uploaded the last day of the month. */
const FIRST_HOUR = 8;
/** Later the report is no longer news. */
const LAST_DAY = 7;

export interface ReporterOptions {
  store: ConfigStore;
  live: LiveData;
  monitor: Pick<AlertMonitor, "faults" | "faultsSince">;
  zone: string;
  logger: Logger;
  send?: Send;
  now?: () => DateTime;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Sends a report about the previous month at the start of each month (specs/monthly-report). */
export class MonthlyReporter {
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;
  private lastError: string | null = null;
  private readonly send: Send;
  private readonly now: () => DateTime;

  private constructor(
    private readonly path: string,
    /** yyyy-MM of the last report, or null before the first one. */
    private sentMonth: string | null,
    private readonly o: ReporterOptions,
  ) {
    this.send = o.send ?? createSend();
    this.now = o.now ?? (() => DateTime.now());
  }

  /** A state file that cannot be read is only logged: the report must never keep the hub from starting. */
  static async open(dataDir: string, options: ReporterOptions): Promise<MonthlyReporter> {
    const path = join(dataDir, REPORT_FILE);
    let sentMonth: string | null = null;
    try {
      const raw: unknown = JSON.parse(await readFile(path, "utf8"));
      if (!isObject(raw) || raw.version !== STATE_VERSION || typeof raw.sentMonth !== "string")
        throw new Error("unexpected content");
      sentMonth = raw.sentMonth;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT")
        options.logger.warn(`Cannot read ${path}, the last report may be sent again: ${errorMessage(err)}`);
    }
    return new MonthlyReporter(path, sentMonth, options);
  }

  start(): void {
    this.schedule(FIRST_CHECK_MS);
  }

  /** Waits up to `timeoutMs` for a report that is being sent. */
  async stop(timeoutMs = 30_000): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    if (!this.running) return;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([this.running, new Promise((r) => (timer = setTimeout(r, timeoutMs)))]);
    clearTimeout(timer);
  }

  /** Why the last monthly delivery failed. */
  get error(): string | null {
    return this.o.store.notifications.email?.monthlyReport ? this.lastError : null;
  }

  /** Sends the report if it is due. Never rejects. */
  check(): Promise<void> {
    return (this.running ??= this.runCheck()
      .catch((err: unknown) => {
        this.lastError = errorMessage(err);
        this.o.logger.warn(`Sending the monthly report failed: ${this.lastError}`);
      })
      .finally(() => (this.running = undefined)));
  }

  /** Sends the report about the previous month with the given settings, whether it is due or not. */
  async sendNow(settings: Notifications): Promise<void> {
    const report = await this.build(this.previousMonth());
    if (report.plants.length === 0) throw new Error("Es gibt noch keine eigene Anlage");
    await this.send("email", settings, composeReport(report));
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      void this.check().then(() => this.schedule(CHECK_INTERVAL_MS));
    }, delayMs);
    this.timer.unref();
  }

  private previousMonth(): DateTime {
    return this.now().setZone(this.o.zone).startOf("month").minus({ months: 1 });
  }

  private async runCheck(): Promise<void> {
    const now = this.now().setZone(this.o.zone);
    if (now.day > LAST_DAY || (now.day === 1 && now.hour < FIRST_HOUR)) return;
    const settings = this.o.store.notifications;
    if (!settings.email?.monthlyReport || !this.o.store.installations.some((i) => !i.observed)) return;
    const month = this.previousMonth().toFormat("yyyy-MM");
    if (this.sentMonth !== null && this.sentMonth >= month) return;

    let rejected: string | null = null;
    try {
      await this.sendNow(settings);
    } catch (err) {
      // Repeating it would send it again to those who already have it.
      if (!(err instanceof RejectedRecipients)) throw err;
      rejected = err.message;
      this.o.logger.warn(`The monthly report did not reach everyone: ${rejected}`);
    }
    this.lastError = rejected;
    this.sentMonth = month;
    this.o.logger.info({ month }, "Monthly report sent");
    try {
      await writeAtomically(
        this.path,
        JSON.stringify({ version: STATE_VERSION, sentMonth: month }, null, 2) + "\n",
      );
    } catch (err) {
      this.o.logger.error(`Cannot write ${this.path}: ${errorMessage(err)}`);
    }
  }

  private async build(month: DateTime): Promise<MonthlyReport> {
    const { store, live, monitor, zone, logger } = this.o;
    const database = liveDatabase(store.databases);
    if (!database) throw new Error("Es ist keine Datenbank eingerichtet");
    const end = month.plus({ months: 1 });
    const plants = await Promise.all(
      store.installations
        .filter((i) => !i.observed)
        .map(async (i) => {
          let yields;
          try {
            yields = await live.allYields(database, i.name);
          } catch (err) {
            logger.warn(`Cannot read the yields for the monthly report: ${errorMessage(err)}`);
            throw new Error("Die Datenbank antwortet nicht", { cause: err });
          }
          const faults = monitor.faults(i.id, month, end);
          const watched = alertSettings(i).enabled;
          return reportPlant({ name: i.name, plant: i.plant, yields, faults, watched }, month);
        }),
    );
    const since = monitor.faultsSince.setZone(zone);
    return { month, plants, problemsSince: since > month ? since : null };
  }
}
