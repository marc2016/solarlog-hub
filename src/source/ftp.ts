import { posix } from "node:path";
import { Writable } from "node:stream";
import { Client } from "basic-ftp";
import { SourceFileError, type Source } from "./types.ts";

export interface FtpSettings {
  host: string;
  port: number;
  username: string;
  password: string;
  directory: string;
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
    const entries = await this.client.list(this.directory);
    return entries.filter((e) => e.isFile).map((e) => posix.basename(e.name));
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

  async close(): Promise<void> {
    this.client.close();
  }
}
