import type { DatabaseConfig, Installation } from "../config/schema.ts";
import type { ConfigStore } from "../config/store.ts";
import type { Logger } from "../log.ts";
import type { RefillResult } from "./refill.ts";
import type { ImportResult } from "./runImport.ts";
import type { TargetResult } from "./target.ts";

export interface LastRun {
  startedAt: string;
  finishedAt: string;
  result: "success" | "error";
  error: string | null;
  filesRead: number;
  pointsWritten: number;
  lastRecordAt: string | null;
  /** Result per database; empty when the import failed before or while reading the source. */
  databases: TargetResult[];
}

/** Result of a refill of gaps; `databases` is empty when the source could not be read. */
export interface LastRefill extends RefillResult {
  startedAt: string;
  finishedAt: string;
  error: string | null;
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

type Run<T> = (
  installation: Installation,
  databases: DatabaseConfig[],
  logger: Logger,
  signal: AbortSignal,
) => Promise<T>;
export type RunImport = Run<ImportResult>;
export type RunRefill = Run<RefillResult>;

interface Job {
  installation: Installation;
  timer: NodeJS.Timeout | null;
  running: Promise<void> | null;
  refilling: boolean;
  lastRun: LastRun | null;
  lastSuccessAt: string | null;
  lastRefill: LastRefill | null;
  nextRunAt: number | null;
  lastFinishedAt: number | null;
}

export type TriggerResult = "started" | "busy" | "unknown";

const iso = (ms: number) => new Date(ms).toISOString();
/** The errors of the databases in one text, null when all of them worked. */
const databaseErrors = (databases: { name: string; error: string | null }[]) =>
  databases
    .filter((d) => d.error !== null)
    .map((d) => `${d.name}: ${d.error}`)
    .join("; ") || null;
const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** One polling loop per installation; see specs/import-scheduling. */
export class Scheduler {
  private readonly jobs = new Map<string, Job>();
  private stopped = false;
  /** Aborted on stop(): cuts retry waits short so shutdown is not delayed by them. */
  private readonly abort = new AbortController();
  private readonly unsubscribe: (() => void)[] = [];

  constructor(
    private readonly store: ConfigStore,
    private readonly runImport: RunImport,
    private readonly runRefill: RunRefill,
    private readonly logger: Logger,
  ) {}

  start(): void {
    for (const installation of this.store.installations) this.add(installation);
    const on = <E extends "installationAdded" | "installationUpdated" | "installationRemoved">(
      event: E,
      fn: (...args: never[]) => void,
    ) => {
      this.store.on(event, fn as never);
      this.unsubscribe.push(() => this.store.off(event, fn as never));
    };
    on("installationAdded", (i: Installation) => this.add(i));
    on("installationUpdated", (i: Installation, prev: Installation) => this.update(i, prev));
    on("installationRemoved", (i: Installation) => this.remove(i.id));
  }

  status(id: string): ImportStatus | undefined {
    const job = this.jobs.get(id);
    return job ? this.toStatus(job) : undefined;
  }

  allStatus(): ImportStatus[] {
    return [...this.jobs.values()].map((j) => this.toStatus(j));
  }

  isRunning(id: string): boolean {
    return Boolean(this.jobs.get(id)?.running);
  }

  /** Manual import; also works for disabled installations. */
  trigger(id: string): TriggerResult {
    const job = this.jobs.get(id);
    if (!job) return "unknown";
    if (job.running) return "busy";
    void this.run(job);
    return "started";
  }

  /** Reads the days with gaps again; also works for disabled installations. */
  refill(id: string): TriggerResult {
    const job = this.jobs.get(id);
    if (!job) return "unknown";
    if (job.running) return "busy";
    void this.fillGaps(job);
    return "started";
  }

  /** Resolves when the given installation's running import (if any) has finished. */
  async idle(id: string): Promise<void> {
    await this.jobs.get(id)?.running;
  }

  /** Stops scheduling and waits up to `timeoutMs` for running imports. Returns true if all finished. */
  async stop(timeoutMs = 30_000): Promise<boolean> {
    this.stopped = true;
    this.abort.abort();
    for (const off of this.unsubscribe.splice(0)) off();
    for (const job of this.jobs.values()) this.clearTimer(job);
    const running = [...this.jobs.values()].map((j) => j.running).filter(Boolean);
    if (running.length === 0) return true;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<false>((r) => (timer = setTimeout(() => r(false), timeoutMs)));
    const result = await Promise.race([Promise.all(running).then(() => true as const), timeout]);
    clearTimeout(timer);
    return result;
  }

  private add(installation: Installation): void {
    const job: Job = {
      installation,
      timer: null,
      running: null,
      refilling: false,
      lastRun: null,
      lastSuccessAt: null,
      lastRefill: null,
      nextRunAt: null,
      lastFinishedAt: null,
    };
    this.jobs.set(installation.id, job);
    if (installation.enabled && !this.stopped) void this.run(job);
  }

  private update(installation: Installation, previous: Installation): void {
    const job = this.jobs.get(installation.id);
    if (!job) return this.add(installation);
    job.installation = installation;
    if (job.running || this.stopped) return; // rescheduled with the new settings when the run ends
    if (!installation.enabled) return this.clearTimer(job);
    if (!previous.enabled || job.lastFinishedAt === null) return void this.run(job);
    this.schedule(job, job.lastFinishedAt + installation.intervalSeconds * 1000);
  }

  private remove(id: string): void {
    const job = this.jobs.get(id);
    if (!job) return;
    this.clearTimer(job);
    this.jobs.delete(id); // a running import finishes but is not rescheduled
  }

  private clearTimer(job: Job): void {
    if (job.timer) clearTimeout(job.timer);
    job.timer = null;
    job.nextRunAt = null;
  }

  private schedule(job: Job, dueAt: number): void {
    this.clearTimer(job);
    if (this.stopped || !job.installation.enabled || this.jobs.get(job.installation.id) !== job) return;
    job.nextRunAt = Math.max(dueAt, Date.now());
    job.timer = setTimeout(() => void this.run(job), Math.max(0, dueAt - Date.now()));
  }

  private run(job: Job): Promise<void> {
    if (job.running) return job.running;
    this.clearTimer(job);
    const installation = job.installation;
    const log = this.logger.child({ installation: installation.name });
    const startedAt = Date.now();
    job.running = (async () => {
      let result: ImportResult = { filesRead: 0, databases: [] };
      let error: string | null;
      try {
        result = await this.runImport(installation, this.store.databases, log, this.abort.signal);
        error = databaseErrors(result.databases);
      } catch (err) {
        error = errorMessage(err);
      }
      const pointsWritten = result.databases.reduce((n, d) => n + d.pointsWritten, 0);
      const lastRun: LastRun = {
        startedAt: iso(startedAt),
        finishedAt: iso(Date.now()),
        result: error === null ? "success" : "error",
        error,
        filesRead: result.filesRead,
        pointsWritten,
        lastRecordAt: result.databases.reduce<string | null>(
          (max, d) =>
            d.lastRecordAt !== null && (max === null || d.lastRecordAt > max) ? d.lastRecordAt : max,
          null,
        ),
        databases: result.databases,
      };
      if (error === null) {
        job.lastSuccessAt = lastRun.finishedAt;
        log.info(`Import finished: ${result.filesRead} files read, ${pointsWritten} points written`);
      } else log.error(`Import failed: ${error}`);
      job.lastRun = lastRun;
      job.lastFinishedAt = Date.now();
      job.running = null;
      this.schedule(job, job.lastFinishedAt + job.installation.intervalSeconds * 1000);
    })();
    return job.running;
  }

  private fillGaps(job: Job): Promise<void> {
    this.clearTimer(job);
    const installation = job.installation;
    const log = this.logger.child({ installation: installation.name });
    const startedAt = iso(Date.now());
    job.refilling = true;
    job.running = (async () => {
      let result: RefillResult = { filesRead: 0, filesFailed: 0, databases: [] };
      let error: string | null;
      try {
        result = await this.runRefill(installation, this.store.databases, log, this.abort.signal);
        error = databaseErrors(result.databases);
      } catch (err) {
        error = errorMessage(err);
      }
      if (error !== null) log.error(`Refill failed: ${error}`);
      else {
        const days = result.databases.map((d) => `${d.name}: ${d.filledDays} of ${d.gapDays}`).join(", ");
        log.info(`Refill finished: ${result.filesRead} files read, days with added data in ${days}`);
      }
      job.lastRefill = { ...result, startedAt, finishedAt: iso(Date.now()), error };
      job.refilling = false;
      job.running = null;
      // The next import keeps its time; it is due now if that has passed or none has run yet.
      this.schedule(job, (job.lastFinishedAt ?? 0) + job.installation.intervalSeconds * 1000);
    })();
    return job.running;
  }

  private toStatus(job: Job): ImportStatus {
    return {
      id: job.installation.id,
      name: job.installation.name,
      enabled: job.installation.enabled,
      running: Boolean(job.running),
      refilling: job.refilling,
      lastRun: structuredClone(job.lastRun),
      lastSuccessAt: job.lastSuccessAt,
      lastRefill: structuredClone(job.lastRefill),
      nextRunAt: job.nextRunAt === null ? null : iso(job.nextRunAt),
    };
  }
}
