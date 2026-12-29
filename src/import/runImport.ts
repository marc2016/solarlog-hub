import { DateTime } from "luxon";
import type { DatabaseConfig, Installation, SourceConfig } from "../config/schema.ts";
import { getDriver } from "../database/registry.ts";
import type { Logger } from "../log.ts";
import { parseBaseVars } from "../parse/baseVars.ts";
import { DataCollection } from "../parse/collect.ts";
import { localDay } from "../parse/time.ts";
import { type PlantInfo, plantInfoFromBaseVars } from "../plantInfo.ts";
import { selectFiles } from "../source/select.ts";
import type { Source } from "../source/types.ts";
import { abortableSleep, ImportError } from "./abort.ts";
import { openImportSource } from "./importSource.ts";
import { readBaseVars, storeFiles } from "./storeFiles.ts";
import { ImportTarget, type RetryOptions, type TargetResult } from "./target.ts";

export interface ImportResult {
  filesRead: number;
  /** One entry per enabled database; at least one. */
  databases: TargetResult[];
}

export interface ImportOptions {
  zone: string;
  logger: Logger;
  /** Write to the databases after this many data files (default 50). */
  flushEveryFiles?: number;
  retry?: RetryOptions;
  openSource?: (source: SourceConfig) => Promise<Source>;
  /** Gets what the source says about the plant. */
  onPlantInfo?: (info: PlantInfo) => void;
  /** Aborts waits between retries (used on shutdown). */
  signal?: AbortSignal;
}

/**
 * One import run of one installation into all enabled databases. Rejects when the
 * source cannot be read; a failing database is reported in its result instead.
 */
export async function runImport(
  installation: Installation,
  databases: DatabaseConfig[],
  opts: ImportOptions,
): Promise<ImportResult> {
  const { zone, logger } = opts;
  const enabled = databases.filter((d) => d.enabled);
  if (enabled.length === 0) throw new ImportError("No database is configured");

  const targets = enabled.map(
    (d) => new ImportTarget(d, getDriver(d.type).open(d.settings), installation.name, zone),
  );
  try {
    const retry: RetryOptions = {
      sleep: (ms) => abortableSleep(ms, opts.signal),
      onRetry: (database, attempt, err) =>
        logger.warn(
          { err: String(err) },
          `Querying the last record in ${database} failed (attempt ${attempt}), retrying in 60 s`,
        ),
      ...opts.retry,
    };
    await Promise.all(targets.map((t) => t.findLastRecord(retry)));
    const filesRead = await importFiles(installation, targets, opts);
    return { filesRead, databases: targets.map((t) => t.result()) };
  } finally {
    await Promise.all(targets.map((t) => t.close()));
  }
}

/** Reads the files the databases still need and writes their points. Returns the number of files read. */
async function importFiles(
  installation: Installation,
  targets: ImportTarget[],
  opts: ImportOptions,
): Promise<number> {
  const { zone, logger } = opts;
  const working = targets.filter((t) => t.error === null);
  if (working.length === 0) return 0;

  const lastRecord = DateTime.min(...working.map((t) => t.lastRecord))!;
  logger.debug(`Importing from ${lastRecord.toISO()} on`);

  const source = await (opts.openSource
    ? opts.openSource(installation.source)
    : openImportSource(installation.source, { logger, signal: opts.signal }));
  try {
    const baseVars = await readBaseVars(source);
    const collection = DataCollection.fromBaseVars(baseVars, zone, lastRecord);
    opts.onPlantInfo?.(plantInfoFromBaseVars(parseBaseVars(baseVars)));
    logger.debug(`${collection.inverters.length} inverters in base_vars.js`);

    const names = await source.list([
      { from: localDay(lastRecord, zone), to: localDay(DateTime.now(), zone) },
    ]);
    const { historyFiles, minuteFiles, todayFiles } = selectFiles(names, lastRecord, zone);
    logger.debug(`${minuteFiles.length} minute files selected`);

    const store = (files: string[]) =>
      storeFiles(source, files, collection, targets, {
        system: installation.name,
        logger,
        flushEveryFiles: opts.flushEveryFiles,
      });
    // Daily history first: the next import resumes at the last minute record, so it would
    // not read older days again if this one broke off before storing them.
    const history = await store(historyFiles);
    const minutes = await store([...minuteFiles, ...todayFiles]);
    return history.read + minutes.read;
  } finally {
    await source.close().catch(() => undefined);
  }
}
