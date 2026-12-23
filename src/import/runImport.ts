import { DateTime } from "luxon";
import type { DatabaseConfig, Installation } from "../config/schema.ts";
import { getDriver } from "../database/registry.ts";
import type { Logger } from "../log.ts";
import { DataCollection } from "../parse/collect.ts";
import { FtpSource } from "../source/ftp.ts";
import { LocalSource } from "../source/local.ts";
import { selectFiles } from "../source/select.ts";
import { SourceFileError, type Source } from "../source/types.ts";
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
  openSource?: (installation: Installation) => Promise<Source>;
  /** Aborts waits between retries (used on shutdown). */
  signal?: AbortSignal;
}

/** Sleeps `ms`, or rejects as soon as `signal` is aborted. */
export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ImportError("Import aborted: service is shutting down"));
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ImportError("Import aborted: service is shutting down"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export class ImportError extends Error {
  override name = "ImportError";
}

export function openSource(installation: Installation): Promise<Source> {
  const s = installation.source;
  if (s.type === "local") return Promise.resolve(new LocalSource(s.directory));
  return FtpSource.connect(s);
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
  const flushEvery = opts.flushEveryFiles ?? 50;
  const working = () => targets.filter((t) => t.error === null);
  if (working().length === 0) return 0;

  const lastRecord = DateTime.min(...working().map((t) => t.lastRecord))!;
  logger.debug(`Importing from ${lastRecord.toISO()} on`);

  const source = await (opts.openSource ?? openSource)(installation);
  try {
    const collection = DataCollection.fromBaseVars(await readBaseVars(source), zone, lastRecord);
    logger.debug(`${collection.inverters.length} inverters in base_vars.js`);

    const flush = async () => {
      // In time order, so a failed write leaves no gap before the last stored record.
      const points = collection
        .points(installation.name)
        .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
      collection.clear();
      await Promise.all(targets.map((t) => t.write(points)));
      if (points.length > 0) logger.debug(`${points.length} points written`);
    };

    const { historyFiles, minuteFiles, todayFiles } = selectFiles(await source.list(), lastRecord, zone);
    logger.debug(`${minuteFiles.length} minute files selected`);

    let filesRead = 0;
    const readAll = async (files: string[]) => {
      for (const [i, file] of files.entries()) {
        if (working().length === 0) return;
        try {
          collection.addFile(await source.read(file));
          filesRead++;
          logger.debug(`Read ${file} (${i + 1}/${files.length})`);
        } catch (err) {
          if (!(err instanceof SourceFileError)) throw err;
          logger.error(err.message);
        }
        if ((i + 1) % flushEvery === 0) await flush();
      }
      await flush();
    };
    // Daily history first: the next import resumes at the last minute record, so it would
    // not read older days again if this one broke off before storing them.
    await readAll(historyFiles);
    await readAll([...minuteFiles, ...todayFiles]);
    return filesRead;
  } finally {
    await source.close().catch(() => undefined);
  }
}

async function readBaseVars(source: Source): Promise<string> {
  try {
    return await source.read("base_vars.js");
  } catch (err) {
    const reason =
      err instanceof SourceFileError && err.cause instanceof Error ? err.cause.message : String(err);
    throw new ImportError(`base_vars.js could not be read: ${reason}`, { cause: err });
  }
}
