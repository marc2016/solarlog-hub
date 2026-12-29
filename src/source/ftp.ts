import { posix } from "node:path";
import { Writable } from "node:stream";
import { Client, FTPError } from "basic-ftp";
import { SourceFileError, type Source, type SourceFile } from "./types.ts";

export interface FtpSettings {
  host: string;
  port: number;
  username: string;
  password: string;
  directory: string;
}

const QUIT_TIMEOUT_MS = 2_000;

/**
 * True when the server refused the connection because too many are open. Code 530 alone
 * does not tell, since it also stands for a wrong password.
 */
export function isServerFull(err: unknown): boolean {
  return (
    err instanceof FTPError &&
    (err.code === 421 || err.code === 530) &&
    /too many|maximum|\bmax\b|limit/i.test(err.message) &&
    /connections?|connected|clients|sessions|users/i.test(err.message)
  );
}

/** One FTP connection per import; files are downloaded into memory. */
export class FtpSource implements Source {
  private constructor(
    private readonly client: Client,
    private readonly directory: string,
  ) {}

  static async connect(settings: FtpSettings, timeoutMs = 30_000): Promise<FtpSource> {
    const client = new Client(timeoutMs);
    try {
      await client.access({
        host: settings.host,
        port: settings.port,
        // Empty credentials mean anonymous login, as in the Python exporter.
        user: settings.username || "anonymous",
        password: settings.username ? settings.password : settings.password || "anonymous",
        secure: false,
      });
    } catch (err) {
      client.close();
      throw err;
    }
    return new FtpSource(client, settings.directory || "/");
  }

  async list(): Promise<string[]> {
    return (await this.listFiles()).map((f) => f.name);
  }

  async listFiles(): Promise<SourceFile[]> {
    const entries = await this.client.list(this.directory);
    return entries
      .filter((e) => e.isFile)
      .map((e) => ({ name: posix.basename(e.name), size: e.size, modifiedAt: e.modifiedAt ?? null }));
  }

  async read(name: string): Promise<string> {
    const chunks: Buffer[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _enc, done) {
        chunks.push(chunk);
        done();
      },
    });
    try {
      await this.client.downloadTo(sink, posix.join(this.directory, posix.basename(name)));
    } catch (err) {
      if (this.client.closed) throw err; // connection lost: not a per-file problem
      throw new SourceFileError(name, err);
    }
    return Buffer.concat(chunks).toString("latin1");
  }

  /** Logs out first: some servers keep counting a connection that just disappears. */
  async close(): Promise<void> {
    if (!this.client.closed) {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<void>((resolve) => (timer = setTimeout(resolve, QUIT_TIMEOUT_MS)));
      const quit = this.client.send("QUIT").catch(() => undefined);
      await Promise.race([quit, timeout]);
      clearTimeout(timer);
    }
    this.client.close();
  }
}
