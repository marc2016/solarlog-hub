import { DateTime } from "luxon";
import type { DatabaseConfig, Installation, SourceConfig } from "../config/schema.ts";
import { computeCoverage, type DaySpan, gapSpans, readStoredData } from "../coverage.ts";
import { getDriver } from "../database/registry.ts";
import type { Database } from "../database/types.ts";
import type { Logger } from "../log.ts";
import { MEASUREMENT_DAY, MEASUREMENT_MIN, type PointData } from "../model.ts";
import { DataCollection } from "../parse/collect.ts";
import { localDay } from "../parse/time.ts";
import { minuteFileDay, selectFiles } from "../source/select.ts";
import type { Source } from "../source/types.ts";
import { ImportError } from "./abort.ts";
import { openImportSource } from "./importSource.ts";
import { type PointTarget, readBaseVars, storeFiles } from "./storeFiles.ts";

/** What one refill did in one database. */
export interface RefillTargetResult {
  id: string;
  name: string;
  /** Days with gaps before the refill. */
  gapDays: number;
  /** Those of them on which data was added. */
  filledDays: number;
  pointsWritten: number;
  error: string | null;
}

export interface RefillResult {
  filesRead: number;
  /** Files that exist but could not be read. */
  filesFailed: number;
  /** One entry per enabled database; at least one. */
  databases: RefillTargetResult[];
}

export interface RefillOptions {
  zone: string;
  logger: Logger;
  flushEveryFiles?: number;
  openSource?: (source: SourceConfig) => Promise<Source>;
  signal?: AbortSignal;
  now?: () => DateTime;
}

/**
 * Reads the files of the days with gaps again and stores their points. Every enabled
 * database gets only its own gaps filled. Rejects when the source cannot be read; a failing
 * database is reported in its result instead.
 */
export async function runRefill(
  installation: Installation,
  databases: DatabaseConfig[],
  opts: RefillOptions,
): Promise<RefillResult> {
  const { zone, logger } = opts;
  const enabled = databases.filter((d) => d.enabled);
  if (enabled.length === 0) throw new ImportError("No database is configured");
  const today = localDay((opts.now ?? DateTime.now)(), zone);

  const targets = enabled.map((d) => new RefillTarget(d, getDriver(d.type).open(d.settings), zone));
  try {
    await Promise.all(targets.map((t) => t.findGaps(installation.name, today)));
    const days = [...new Set(targets.flatMap((t) => [...t.days]))].sort();
    logger.debug(`${days.length} days with gaps`);
    const files =
      days.length > 0 ? await refillDays(installation, days, targets, opts) : { read: 0, failed: 0 };
    return {
      filesRead: files.read,
      filesFailed: files.failed,
      databases: targets.map((t) => t.result()),
    };
  } finally {
    await Promise.all(targets.map((t) => t.close()));
  }
}

async function refillDays(
  installation: Installation,
  days: string[],
  targets: RefillTarget[],
  opts: RefillOptions,
): Promise<{ read: number; failed: number }> {
  const { zone, logger } = opts;
  const source = await (opts.openSource
    ? opts.openSource(installation.source)
    : openImportSource(installation.source, { logger, signal: opts.signal }));
  try {
    const firstDay = DateTime.fromISO(days[0]!, { zone });
    const collection = DataCollection.fromBaseVars(await readBaseVars(source), zone, firstDay);
    const { historyFiles, minuteFiles } = selectFiles(await source.list(toSpans(days)), firstDay, zone);
    const wanted = new Set(days);
    const files = [...historyFiles, ...minuteFiles.filter((name) => wanted.has(minuteFileDay(name)!))];
    return await storeFiles(source, files, collection, targets, {
      system: installation.name,
      logger,
      flushEveryFiles: opts.flushEveryFiles,
    });
  } finally {
    await source.close().catch(() => undefined);
  }
}

const nextDay = (day: string, step = 1) =>
  DateTime.fromISO(day, { zone: "utc" }).plus({ days: step }).toISODate()!;

/** Joins consecutive days (yyyy-MM-dd, oldest first). */
function toSpans(days: string[]): DaySpan[] {
  const spans: DaySpan[] = [];
  for (const day of days) {
    const last = spans.at(-1);
    if (last && nextDay(last.to) === day) last.to = day;
    else spans.push({ from: day, to: day });
  }
  return spans;
}

/** One database during one refill. */
class RefillTarget implements PointTarget {
  error: string | null = null;
  /** Days with gaps, yyyy-MM-dd. */
  readonly days = new Set<string>();
  /** What was stored before: UTC hours (yyyy-MM-ddTHH) with minute records, days with a yield. */
  private hours = new Set<string>();
  private yieldDays = new Set<string>();
  private readonly filled = new Set<string>();
  private pointsWritten = 0;

  constructor(
    private readonly config: DatabaseConfig,
    private readonly database: Database,
    private readonly zone: string,
  ) {}

  async findGaps(system: string, today: string): Promise<void> {
    try {
      const stored = await readStoredData(this.database, system, this.zone);
      this.hours = new Set(stored.hours.map((h) => h.toUTC().toFormat("yyyy-MM-dd'T'HH")));
      this.yieldDays = new Set(stored.yieldDays);
      for (const { from, to } of gapSpans(computeCoverage(stored, today, this.zone), this.zone))
        for (let day = from; day <= to; day = nextDay(day)) this.days.add(day);
    } catch (err) {
      this.fail(err);
    }
  }

  async write(points: PointData[]): Promise<void> {
    if (this.error !== null) return;
    // Many points share a time, so each time is converted once.
    const dayOf = new Map<string, string>();
    for (const { time } of points)
      if (!dayOf.has(time)) dayOf.set(time, localDay(DateTime.fromISO(time), this.zone));
    const needed = points.filter((p) => this.days.has(dayOf.get(p.time)!));
    if (needed.length === 0) return;
    try {
      await this.database.write(needed);
    } catch (err) {
      return this.fail(err);
    }
    this.pointsWritten += needed.length;
    for (const { measurement, time } of needed) {
      const day = dayOf.get(time)!;
      const isNew =
        measurement === MEASUREMENT_MIN
          ? !this.hours.has(time.slice(0, 13))
          : measurement === MEASUREMENT_DAY && !this.yieldDays.has(day);
      if (isNew) this.filled.add(day);
    }
  }

  async close(): Promise<void> {
    await this.database.close().catch(() => undefined);
  }

  result(): RefillTargetResult {
    return {
      id: this.config.id,
      name: this.config.name,
      gapDays: this.days.size,
      filledDays: this.filled.size,
      pointsWritten: this.pointsWritten,
      error: this.error,
    };
  }

  private fail(err: unknown): void {
    this.error = err instanceof Error ? err.message : String(err);
  }
}
