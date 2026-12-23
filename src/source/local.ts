import { readFile, readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { SourceFileError, type Source } from "./types.ts";

export class LocalSource implements Source {
  constructor(private readonly directory: string) {}

  async list(): Promise<string[]> {
    const entries = await readdir(this.directory, { withFileTypes: true });
    return entries.filter((e) => e.isFile()).map((e) => e.name);
  }

  async read(name: string): Promise<string> {
    try {
      return (await readFile(join(this.directory, basename(name)))).toString("latin1");
    } catch (err) {
      throw new SourceFileError(name, err);
    }
  }

  async close(): Promise<void> {}
}
