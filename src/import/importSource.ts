import { lookup } from "node:dns/promises";
import type { SourceConfig } from "../config/schema.ts";
import type { Logger } from "../log.ts";
import { isServerFull } from "../source/ftp.ts";
import { openSource } from "../source/open.ts";
import type { Source } from "../source/types.ts";
import { abortableSleep, orAborted } from "./abort.ts";
import { Slots } from "./slots.ts";

const MAX_PER_SERVER = 3;
const TRIES = 5;
const RETRY_MS = 60_000;

const ftpSlots = new Slots(MAX_PER_SERVER);

/**
 * Names the server behind an FTP host by its addresses, so that installations with different
 * users, or with different names for the same server, are recognised as sharing it.
 */
async function serverKey(host: string, port: number): Promise<string> {
  try {
    const addresses = (await lookup(host, { all: true })).map((a) => a.address);
    return `${addresses.sort().join(",")}:${port}`;
  } catch {
    return `${host.toLowerCase()}:${port}`; // connecting reports the error
  }
}

export interface ImportSourceOptions {
  logger: Logger;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
  /** How often to try while the server is full (default 5). */
  tries?: number;
}

/**
 * Opens the source of an import. FTP servers limit the connections per host, so imports
 * from the same server take turns, and a server that is full is tried again later.
 */
export async function openImportSource(config: SourceConfig, opts: ImportSourceOptions): Promise<Source> {
  if (config.type !== "ftp") return openSource(config);
  const { logger, signal, tries = TRIES } = opts;
  const sleep = opts.sleep ?? ((ms: number) => abortableSleep(ms, signal));

  const key = await orAborted(serverKey(config.host, config.port), signal);
  const release = await ftpSlots.acquire(key, signal);
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        const source = await openSource(config);
        return {
          list: (ranges) => source.list(ranges),
          ...(source.listFiles && { listFiles: () => source.listFiles!() }),
          read: (name) => source.read(name),
          close: () => source.close().finally(release),
        };
      } catch (err) {
        if (attempt >= tries || !isServerFull(err)) throw err;
        logger.warn(
          { err: String(err) },
          `The FTP server has too many connections (attempt ${attempt}), retrying in ${RETRY_MS / 1000} s`,
        );
        await sleep(RETRY_MS);
      }
    }
  } catch (err) {
    release();
    throw err;
  }
}
