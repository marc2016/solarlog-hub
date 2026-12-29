import { DateTime } from "luxon";
import type { SourceFile } from "./source/types.ts";

export interface Backup {
  name: string;
  /** Recorded values or the settings of the Solar-Log. */
  kind: "data" | "config";
  /** In bytes. */
  size: number;
  /** Local day (yyyy-MM-dd) from the file name, else of the last change. */
  date: string | null;
}

/**
 * Names used by a Solar-Log: backup_data_13.01.19.dat, solarlog_backup_190113.dat,
 * config_1a2b3c4d.dat, solarlog_config.dat. No paths and no control characters.
 */
export function backupKind(name: string): Backup["kind"] | null {
  // eslint-disable-next-line no-control-regex
  if (/[/\\\x00-\x1f\x7f]/.test(name) || !/\.dat$/i.test(name)) return null;
  if (/backup/i.test(name)) return "data";
  return /config/i.test(name) ? "config" : null;
}

/** The date in the name survives copying the files to another server. */
function dateInName(name: string): string | null {
  const dotted = /(?<!\d)(\d\d\.\d\d\.\d\d)\.dat$/i.exec(name);
  if (dotted) return DateTime.fromFormat(dotted[1]!, "dd.MM.yy", { zone: "utc" }).toISODate();
  const compact = /_(\d{6})\.dat$/i.exec(name);
  return compact && DateTime.fromFormat(compact[1]!, "yyMMdd", { zone: "utc" }).toISODate();
}

/** The backups among the files of a directory, newest first, those without a date last. */
export function findBackups(files: SourceFile[], zone: string): Backup[] {
  const backups: Backup[] = [];
  for (const { name, size, modifiedAt } of files) {
    const kind = backupKind(name);
    if (kind === null) continue;
    const date =
      dateInName(name) ?? (modifiedAt && DateTime.fromJSDate(modifiedAt).setZone(zone).toISODate());
    backups.push({ name, kind, size, date });
  }
  return backups.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || a.name.localeCompare(b.name));
}
