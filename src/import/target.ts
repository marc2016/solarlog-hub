import { DateTime } from "luxon";
import type { DatabaseConfig } from "../config/schema.ts";
import type { Database } from "../database/types.ts";
import { MEASUREMENT_MIN, type PointData } from "../model.ts";
import { toInfluxTime } from "../parse/time.ts";

/** What one import did in one database. */
export interface TargetResult {
  id: string;
  name: string;
  pointsWritten: number;
  /** Newest minute record stored after the import, null when unknown or none. */
  lastRecordAt: string | null;
  error: string | null;
}

export interface RetryOptions {
  tries?: number;
  delayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  onRetry?: (database: string, attempt: number, error: unknown) => void;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * One database during one import. A failure is remembered and ends the import for
 * this database only.
 */
export class ImportTarget {
  error: string | null = null;
  /** Newest stored minute record before this import; 2000-01-01 when there is none. */
  lastRecord: DateTime;
  private found = false;
  private pointsWritten = 0;
  private firstTime = "";
  private newestTime = "";

  constructor(
    private readonly config: DatabaseConfig,
    private readonly database: Database,
    private readonly system: string,
    private readonly zone: string,
  ) {
    this.lastRecord = DateTime.fromObject({ year: 2000, month: 1, day: 1 }, { zone });
  }

  get name(): string {
    return this.config.name;
  }

  /** Looks up where the previous import stopped: up to 3 tries, 60 s apart. */
  async findLastRecord({ tries = 3, delayMs = 60_000, sleep, onRetry }: RetryOptions): Promise<void> {
    const wait = sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    try {
      for (let attempt = 1; ; attempt++) {
        try {
          const last = await this.database.lastRecord(this.system);
          if (last) {
            this.lastRecord = last;
            this.found = true;
          }
          break;
        } catch (err) {
          if (attempt >= tries) throw err;
          onRetry?.(this.name, attempt, err);
          await wait(delayMs);
        }
      }
      // The last stored day is written again, so points added to it since then are not missed.
      this.firstTime = toInfluxTime(this.lastRecord.setZone(this.zone).startOf("day"));
    } catch (err) {
      this.error = errorMessage(err);
    }
  }

  /** Writes the points this database still needs. `points` must be in time order. */
  async write(points: PointData[]): Promise<void> {
    if (this.error !== null) return;
    const needed = points.filter((p) => p.time >= this.firstTime);
    if (needed.length === 0) return;
    try {
      await this.database.write(needed);
      this.pointsWritten += needed.length;
      for (const p of needed)
        if (p.measurement === MEASUREMENT_MIN && p.time > this.newestTime) this.newestTime = p.time;
    } catch (err) {
      this.error = errorMessage(err);
    }
  }

  async close(): Promise<void> {
    await this.database.close().catch(() => undefined);
  }

  result(): TargetResult {
    const stored = this.found ? this.lastRecord : null;
    const written = this.newestTime ? DateTime.fromISO(this.newestTime, { zone: "utc" }) : null;
    const newest = stored && written ? DateTime.max(stored, written) : (written ?? stored);
    return {
      id: this.config.id,
      name: this.name,
      pointsWritten: this.pointsWritten,
      lastRecordAt: newest?.toUTC().toISO() ?? null,
      error: this.error,
    };
  }
}
