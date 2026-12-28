import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DateTime } from "luxon";
import { describe, expect, test } from "vitest";
import type { DatabaseConfig, Installation } from "../src/config/schema.ts";
import { runImport } from "../src/import/runImport.ts";
import { type RefillOptions, runRefill } from "../src/import/refill.ts";
import { LocalSource } from "../src/source/local.ts";
import { SourceFileError } from "../src/source/types.ts";
import { silentLogger } from "./appHelpers.ts";
import { startFtp } from "./ftpServer.ts";
import { ROOT_DIR } from "./helpers.ts";
import { type MemoryDatabase, memoryConfig } from "./memoryDatabase.ts";

const zone = "Europe/Berlin";
const now = () => DateTime.fromISO("2024-05-11T12:00", { zone });
const opts: RefillOptions = { zone, logger: silentLogger, now };
const START = DateTime.fromISO("2024-05-01", { zone });

const dach = (directory: string): Installation => ({
  id: "i1",
  name: "Dach",
  enabled: true,
  intervalSeconds: 600,
  source: { type: "local", directory },
});
const fileOf = (day: number) => `min2405${String(day).padStart(2, "0")}.js`;

/** An export directory with 1 to 10 May 2024, records from 10 to 14 h, and the daily history. */
function exportDirectory(): string {
  const dir = mkdtempSync(join(tmpdir(), "sl-refill-"));
  copyFileSync(join(ROOT_DIR, "tests/assets/base_vars.js"), join(dir, "base_vars.js"));
  const days = Array.from({ length: 10 }, (_, d) => START.plus({ days: d }).toFormat("dd.MM.yy"));
  days.forEach((day, i) =>
    writeFileSync(
      join(dir, fileOf(i + 1)),
      [10, 11, 12, 13, 14].map((h) => `m[mi++]="${day} ${h}:00:00|1;2;3;4;5|6;7;8;9;10"`).join("\n"),
    ),
  );
  writeFileSync(join(dir, "days_hist.js"), days.map((d) => `da[dx++]="${d}|100;10|200;20"`).join("\n"));
  return dir;
}

/** Imports everything, then forgets the points for which `lost` is true. */
async function filled(dir: string, name: string, lost: (day: number, hour: number, m: string) => boolean) {
  const { db, config } = memoryConfig(name);
  await runImport(dach(dir), [config], opts);
  const all = new Map(db.points);
  for (const [key, p] of all) {
    const t = DateTime.fromISO(p.time, { zone });
    if (lost(t.day, t.hour, p.measurement)) db.points.delete(key);
  }
  return { db, config, all };
}
const keys = (points: Map<string, unknown>) => [...points.keys()].sort();

/** Runs a refill and returns the files it read. */
async function refill(dir: string, configs: DatabaseConfig[], broken: string[] = []) {
  const read: string[] = [];
  const real = new LocalSource(dir);
  const result = await runRefill(dach(dir), configs, {
    ...opts,
    openSource: async () => ({
      list: () => real.list(),
      read: async (name) => {
        read.push(name);
        if (broken.includes(name)) throw new SourceFileError(name, new Error("550 Permission denied"));
        return real.read(name);
      },
      close: async () => {},
    }),
  });
  return { result, read };
}

describe("runRefill", () => {
  test("fills missing days, days with a yield only and interruptions, and reads only their files", async () => {
    const dir = exportDirectory();
    const { db, config, all } = await filled(
      dir,
      "A",
      (day, hour, m) =>
        day === 3 ||
        day === 4 ||
        (day === 6 && m !== "solarlog_day") ||
        (day === 8 && [11, 12].includes(hour)),
    );
    expect(db.points.size).toBeLessThan(all.size);
    const { result, read } = await refill(dir, [config]);
    expect(read).toEqual(["base_vars.js", "days_hist.js", ...[3, 4, 6, 8].map(fileOf)]);
    expect(keys(db.points)).toEqual(keys(all));
    expect(result).toMatchObject({ filesRead: 5, filesFailed: 0 });
    expect(result.databases[0]).toMatchObject({ name: "A", gapDays: 4, filledDays: 4, error: null });
    expect((await refill(dir, [config])).read).toEqual([]);
  });

  test("days whose files are gone or unreadable stay gaps", async () => {
    const dir = exportDirectory();
    const { config } = await filled(dir, "A", (day) => [3, 5, 7].includes(day));
    rmSync(join(dir, "days_hist.js"));
    rmSync(join(dir, fileOf(3)));
    const { result } = await refill(dir, [config], [fileOf(5)]);
    expect(result).toMatchObject({ filesRead: 1, filesFailed: 1 });
    expect(result.databases[0]).toMatchObject({ gapDays: 3, filledDays: 1 });
  });

  test("a file without new records does not count as added data", async () => {
    const dir = exportDirectory();
    const { config } = await filled(dir, "A", (day, hour) => day === 8 && [11, 12].includes(hour));
    const file = join(dir, fileOf(8));
    const lines = readFileSync(file, "latin1").split("\n");
    writeFileSync(file, [lines[0], ...lines.slice(3)].join("\n"));
    const { result } = await refill(dir, [config]);
    expect(result.databases[0]).toMatchObject({ gapDays: 1, filledDays: 0 });
  });

  test("every database gets its own days, and a failing one does not stop the others", async () => {
    const dir = exportDirectory();
    const a = await filled(dir, "A", (day) => day === 2);
    const b = await filled(dir, "B", (day) => day === 5);
    const c = memoryConfig("C");
    c.db.recordedHours = async () => {
      throw new Error("ECONNREFUSED");
    };
    const written = (db: MemoryDatabase) => {
      const days = new Set<number>();
      db.beforeWrite = (points) => points.forEach((p) => days.add(DateTime.fromISO(p.time, { zone }).day));
      return days;
    };
    const [daysA, daysB] = [written(a.db), written(b.db)];
    const { result } = await refill(dir, [a.config, b.config, c.config]);
    expect([[...daysA], [...daysB]]).toEqual([[2], [5]]);
    expect(result.databases.map((d) => [d.name, d.filledDays, d.error])).toEqual([
      ["A", 1, null],
      ["B", 1, null],
      ["C", 0, "ECONNREFUSED"],
    ]);
  });

  test("a failed write is reported", async () => {
    const dir = exportDirectory();
    const { db, config } = await filled(dir, "A", (day) => day === 2);
    db.beforeWrite = () => {
      throw new Error("disk full");
    };
    const { result } = await refill(dir, [config]);
    expect(result.databases[0]).toMatchObject({ filledDays: 0, pointsWritten: 0, error: "disk full" });
  });

  test("reads from a real FTP server", async () => {
    const dir = exportDirectory();
    const { db, config, all } = await filled(dir, "A", (day) => day === 4);
    const ftp = await startFtp(dir, { user: "u", password: "p" });
    try {
      const source = {
        type: "ftp" as const,
        host: "127.0.0.1",
        port: ftp.port,
        username: "u",
        password: "p",
        directory: "/",
      };
      const result = await runRefill({ ...dach(dir), source }, [config], opts);
      expect(result.databases[0]).toMatchObject({ gapDays: 1, filledDays: 1, error: null });
      expect(keys(db.points)).toEqual(keys(all));
    } finally {
      await ftp.close();
    }
  });
});
