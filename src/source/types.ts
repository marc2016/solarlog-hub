/** Where an installation's Solar-Log export files are read from. */
export interface Source {
  /** File names (no directory) in the export directory. */
  list(): Promise<string[]>;
  /** Reads one file as ISO-8859-1 text. Rejects with SourceFileError if it cannot be read. */
  read(name: string): Promise<string>;
  close(): Promise<void>;
}

/** A single file could not be read; the import can go on with other files. */
export class SourceFileError extends Error {
  override name = "SourceFileError";
  constructor(
    readonly file: string,
    cause: unknown,
  ) {
    super(`Cannot read ${file}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  }
}
