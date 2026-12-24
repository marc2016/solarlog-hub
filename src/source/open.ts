import type { SourceConfig } from "../config/schema.ts";
import { FtpSource } from "./ftp.ts";
import { HttpSource } from "./http.ts";
import { LocalSource } from "./local.ts";
import type { Source } from "./types.ts";

/** Connects to a source. `timeoutMs` limits single network operations. */
export async function openSource(config: SourceConfig, timeoutMs?: number): Promise<Source> {
  switch (config.type) {
    case "local":
      return new LocalSource(config.directory);
    case "http":
      return new HttpSource(config.url, timeoutMs);
    case "ftp":
      return FtpSource.connect(config, timeoutMs);
  }
}
