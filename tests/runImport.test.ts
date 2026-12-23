import { copyFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DateTime } from "luxon";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { DatabaseConfig, Installation } from "../src/config/schema.ts";
import { runImport } from "../src/import/runImport.ts";
import { createLogger } from "../src/log.ts";
import { LocalSource } from "../src/source/local.ts";
import { SourceFileError, type Source } from "../src/source/types.ts";
import { influxInput } from "./appHelpers.ts";
import { ROOT_DIR } from "./helpers.ts";
import { startInfluxStub, type InfluxStub } from "./influxStub.ts";
import { memoryConfig } from "./memoryDatabase.ts";

const logger = createLogger(false, { write: () => true } as never);
const Z = "Europe/Berlin";

function installation(directory: string, name = "PV-Anlage"): Installation {
  return { id: "i1", name, enabled: true, intervalSeconds: 600, source: { type: "local", directory } };
}

const writtenLines = (stub: InfluxStub) => stub.writes.flatMap((w) => w.body.split("\n").filter(Boolean));

describe("runImport", () => {
  let stub: InfluxStub;
  let influx: DatabaseConfig[];
  beforeEach(async () => {
    stub = await startInfluxStub();
    influx = [{ id: "db", enabled: true, ...influxInput(stub.url) }];
  });
  afterEach(async () => stub.close());

  test("imports fixture files and reports counts", async () => {
    stub.queryRows = [{ _time: "2021-03-01T13:00:00Z" }];
    const result = await runImport(installation(join(ROOT_DIR, "tests/assets")), influx, { zone: Z, logger });
    // selected: min220102.js (minute) + days.js, days_hist.js, min_day.js; minTEST.js is not a minYYMMDD file
    expect(result.filesRead).toBe(4);
    const [db] = result.databases;
    expect(db).toMatchObject({ id: "db", name: "InfluxDB", error: null });
    expect(db!.pointsWritten).toBe(writtenLines(stub).length);
    expect(db!.pointsWritten).toBeGreaterThan(0);
    expect(writtenLines(stub).every((l) => l.includes("system=PV-Anlage"))).toBe(true);
  });

  test("flushes at least every 50 files", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-import-"));
    copyFileSync(join(ROOT_DIR, "tests/assets/base_vars.js"), join(dir, "base_vars.js"));
    const start = DateTime.fromISO("2021-01-01", { zone: Z });
    for (let d = 0; d < 120; d++) {
      const day = start.plus({ days: d });
      const lines = Array.from({ length: 3 }, (_, i) => {
        const t = day.set({ hour: 12, minute: i * 5 }).toFormat("dd.MM.yy HH:mm:ss");
        return `m[mi++]="${t}|1;2;3;4;5|6;7;8;9;10"`;
      });
      writeFileSync(join(dir, `min${day.toFormat("yyMMdd")}.js`), lines.join("\r\n"));
    }
    stub.queryRows = [];
    const result = await runImport(installation(dir), influx, { zone: Z, logger });
    expect(result.filesRead).toBe(120);
    expect(stub.writes.length).toBe(3); // after 50, 100 and at the end
    expect(result.databases[0]!.pointsWritten).toBe(120 * 3 * 2 * 2); // files x lines x inverters x (minute + string)
    // newest minute record: 2021-04-30 12:10 Berlin (CEST)
    expect(result.databases[0]!.lastRecordAt).toBe("2021-04-30T10:10:00.000Z");
  });

  test("nothing is written when base_vars.js is missing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-import-"));
    copyFileSync(join(ROOT_DIR, "tests/assets/days.js"), join(dir, "days.js"));
    await expect(runImport(installation(dir), influx, { zone: Z, logger })).rejects.toThrow(/base_vars\.js/);
    expect(stub.writes).toHaveLength(0);
  });

  test("no enabled database: no source is contacted", async () => {
    let opened = false;
    await expect(
      runImport(installation("/nope"), [{ ...influx[0]!, enabled: false }], {
        zone: Z,
        logger,
        openSource: async () => {
          opened = true;
          return new LocalSource("/nope");
        },
      }),
    ).rejects.toThrow("No database is configured");
    expect(opened).toBe(false);
    expect(stub.requests).toHaveLength(0);
  });

  test("one unreadable file is skipped, the rest is imported", async () => {
    const real = new LocalSource(join(ROOT_DIR, "tests/assets"));
    const flaky: Source = {
      list: async () => ["base_vars.js", "min210301.js", "days.js"],
      read: async (name) => {
        if (name === "min210301.js") throw new SourceFileError(name, new Error("550 Permission denied"));
        return real.read(name);
      },
      close: async () => {},
    };
    const errors: string[] = [];
    const log = createLogger(false, { write: (s: string) => (errors.push(s), true) } as never);
    stub.queryRows = [];
    const result = await runImport(installation("/x"), influx, {
      zone: Z,
      logger: log,
      openSource: async () => flaky,
    });
    expect(result.filesRead).toBe(1);
    expect(result.databases[0]!.pointsWritten).toBeGreaterThan(0);
    expect(errors.join("")).toContain("min210301.js");
  });
});

describe("abortable retry wait", () => {
  test("shutdown cuts the retry wait short", async () => {
    const stub = await startInfluxStub();
    try {
      stub.handlers.set("/api/v2/query", (_r, res) => {
        res.writeHead(500);
        res.end("{}");
      });
      const ac = new AbortController();
      const started = Date.now();
      const run = runImport(installation("/x"), [{ id: "db", enabled: true, ...influxInput(stub.url) }], {
        zone: Z,
        logger,
        signal: ac.signal,
      });
      setTimeout(() => ac.abort(), 200);
      expect((await run).databases[0]!.error).toMatch(/shutting down/);
      expect(Date.now() - started).toBeLessThan(5000);
    } finally {
      await stub.close();
    }
  });
});

describe("several databases", () => {
  const assets = installation(join(ROOT_DIR, "tests/assets"));
  const opts = { zone: Z, logger, retry: { sleep: async () => {} } };

  test("all enabled databases get the same points", async () => {
    const [a, b, off] = [memoryConfig("A"), memoryConfig("B"), memoryConfig("Aus", { enabled: false })];
    const result = await runImport(assets, [a.config, b.config, off.config], opts);
    expect(result.databases.map((d) => [d.name, d.error])).toEqual([
      ["A", null],
      ["B", null],
    ]);
    expect(a.db.points.size).toBeGreaterThan(0);
    expect([...b.db.points.values()]).toEqual([...a.db.points.values()]);
    expect(off.db.points.size + off.db.queries).toBe(0);
    expect([a.db.closed, b.db.closed]).toEqual([1, 1]);
  });

  test("an empty database added later is filled, the other only gets its last day again", async () => {
    const [a, b] = [memoryConfig("A"), memoryConfig("B")];
    await runImport(assets, [a.config], opts);
    const full = a.db.points.size;
    const lastDay: string[] = [];
    a.db.beforeWrite = (points) => lastDay.push(...points.map((p) => p.time));
    await runImport(assets, [a.config, b.config], opts);
    expect(b.db.points.size).toBe(full);
    expect(a.db.points.size).toBe(full);
    const last = (await a.db.lastRecord("PV-Anlage"))!.setZone(Z).startOf("day");
    expect(lastDay.length).toBeGreaterThan(0);
    expect(lastDay.every((t) => DateTime.fromISO(t) >= last)).toBe(true);
  });

  test("a failing database does not stop the other one", async () => {
    const [a, b] = [memoryConfig("A"), memoryConfig("B")];
    b.db.beforeWrite = () => {
      throw new Error("disk full");
    };
    const result = await runImport(assets, [a.config, b.config], opts);
    expect(result.databases.map((d) => d.error)).toEqual([null, "disk full"]);
    expect(result.databases[1]!.pointsWritten).toBe(0);
    expect(a.db.points.size).toBeGreaterThan(0);
  });

  test("unreachable database: 3 tries 60 s apart, and the source is left alone", async () => {
    const a = memoryConfig("A");
    a.db.lastRecord = async () => {
      a.db.queries++;
      throw new Error("ECONNREFUSED");
    };
    const waits: number[] = [];
    let opened = false;
    const result = await runImport(assets, [a.config], {
      ...opts,
      retry: { sleep: async (ms) => void waits.push(ms) },
      openSource: async () => {
        opened = true;
        return new LocalSource("/nope");
      },
    });
    expect(result.databases[0]!.error).toBe("ECONNREFUSED");
    expect(a.db.queries).toBe(3);
    expect(waits).toEqual([60_000, 60_000]);
    expect(opened).toBe(false);
  });

  test("a broken-off first import leaves no gap for the next one", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-resume-"));
    copyFileSync(join(ROOT_DIR, "tests/assets/base_vars.js"), join(dir, "base_vars.js"));
    const start = DateTime.fromISO("2021-01-01", { zone: Z });
    const days = Array.from({ length: 10 }, (_, d) => start.plus({ days: d }));
    for (const day of days)
      writeFileSync(
        join(dir, `min${day.toFormat("yyMMdd")}.js`),
        [12, 13]
          .map((h) => `m[mi++]="${day.toFormat("dd.MM.yy")} ${h}:00:00|1;2;3;4;5|6;7;8;9;10"`)
          .join("\n"),
      );
    writeFileSync(
      join(dir, "days_hist.js"),
      days.map((d) => `da[dx++]="${d.toFormat("dd.MM.yy")}|100;10|200;20"`).join("\n"),
    );
    const [broken, whole] = [memoryConfig("A"), memoryConfig("B")];
    broken.db.beforeWrite = () => {
      if (broken.db.writes === 3) throw new Error("connection lost");
    };
    const flushes = { ...opts, flushEveryFiles: 2 };
    const first = await runImport(installation(dir), [broken.config], flushes);
    expect(first.databases[0]!.error).toBe("connection lost");
    broken.db.beforeWrite = () => {};
    await runImport(installation(dir), [broken.config, whole.config], flushes);
    expect([...broken.db.points.keys()].sort()).toEqual([...whole.db.points.keys()].sort());
    expect(whole.db.points.size).toBe(10 * 2 * 2 * 2 + 10 * 2);
  });
});
