import type { Logger } from "../log.ts";
import type { PointData } from "../model.ts";
import type { DataCollection } from "../parse/collect.ts";
import { SourceFileError, type Source } from "../source/types.ts";
import { ImportError } from "./abort.ts";

/** Takes points; remembers its first failure and ignores all points after it. */
export interface PointTarget {
  readonly error: string | null;
  write(points: PointData[]): Promise<void>;
}

export interface StoreFilesOptions {
  /** The installation's name. */
  system: string;
  logger: Logger;
  /** Write to the databases after this many data files (default 50). */
  flushEveryFiles?: number;
}

/** Reads data files and writes their points to all targets that still work. */
export async function storeFiles(
  source: Source,
  files: string[],
  collection: DataCollection,
  targets: PointTarget[],
  { system, logger, flushEveryFiles = 50 }: StoreFilesOptions,
): Promise<{ read: number; failed: number }> {
  const flush = async () => {
    // In time order, so a failed write leaves no gap before the last stored record.
    const points = collection.points(system).sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
    collection.clear();
    await Promise.all(targets.map((t) => t.write(points)));
    if (points.length > 0) logger.debug(`${points.length} points written`);
  };

  const count = { read: 0, failed: 0 };
  for (const [i, file] of files.entries()) {
    if (targets.every((t) => t.error !== null)) return count;
    try {
      collection.addFile(await source.read(file));
      count.read++;
      logger.debug(`Read ${file} (${i + 1}/${files.length})`);
    } catch (err) {
      if (!(err instanceof SourceFileError)) throw err;
      count.failed++;
      logger.error(err.message);
    }
    if ((i + 1) % flushEveryFiles === 0) await flush();
  }
  await flush();
  return count;
}

export async function readBaseVars(source: Source): Promise<string> {
  try {
    return await source.read("base_vars.js");
  } catch (err) {
    const reason =
      err instanceof SourceFileError && err.cause instanceof Error ? err.cause.message : String(err);
    throw new ImportError(`base_vars.js could not be read: ${reason}`, { cause: err });
  }
}
