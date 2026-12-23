import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { FtpSource } from "../src/source/ftp.ts";
import { LocalSource } from "../src/source/local.ts";
import { selectFiles } from "../src/source/select.ts";
import { SourceFileError } from "../src/source/types.ts";
import { startFtp, type TestFtp } from "./ftpServer.ts";
import { ROOT_DIR } from "./helpers.ts";

const ASSETS = join(ROOT_DIR, "tests", "assets");

describe("LocalSource", () => {
  test("lists files and decodes ISO-8859-1", async () => {
    const src = new LocalSource(ASSETS);
    const names = await src.list();
    expect(names).toContain("base_vars.js");
    expect(names).toContain("minTEST.js");
    expect(await src.read("base_vars.js")).toContain('"PÄC7"');
  });

  test("decodes a latin1 ü", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-"));
    writeFileSync(join(dir, "base_vars.js"), Buffer.from([0x22, 0x53, 0xfc, 0x64, 0x22])); // "Süd"
    expect(await new LocalSource(dir).read("base_vars.js")).toBe('"Süd"');
  });

  test("missing file is a per-file error", async () => {
    await expect(new LocalSource(ASSETS).read("nope.js")).rejects.toBeInstanceOf(SourceFileError);
  });
});

describe("FtpSource", () => {
  let ftp: TestFtp;
  beforeAll(async () => {
    ftp = await startFtp(ROOT_DIR, { user: "solar", password: "pw" });
  });
  afterAll(async () => ftp.close());

  const settings = () => ({
    host: "127.0.0.1",
    port: ftp.port,
    username: "solar",
    password: "pw",
    directory: "/tests/assets",
  });

  test("lists and downloads files over FTP", async () => {
    const src = await FtpSource.connect(settings());
    try {
      const names = await src.list();
      expect(names).toEqual(expect.arrayContaining(["base_vars.js", "minTEST.js", "days.js"]));
      expect(await src.read("base_vars.js")).toContain('"PÄC7"');
      expect(await src.read("minTEST.js")).toContain('m[mi++]="01.03.21 23:55:00|10;20;50214;30;21');
    } finally {
      await src.close();
    }
  });

  test("a missing file is a per-file error and the connection stays usable", async () => {
    const src = await FtpSource.connect(settings());
    try {
      await expect(src.read("min210301.js")).rejects.toBeInstanceOf(SourceFileError);
      await expect(src.read("min210301.js")).rejects.toThrow(/min210301\.js/);
      expect(await src.read("days.js")).toContain("da[dx++]=");
    } finally {
      await src.close();
    }
  });

  test("wrong password fails to connect", async () => {
    await expect(FtpSource.connect({ ...settings(), password: "wrong" })).rejects.toThrow();
  });

  test("anonymous login with empty credentials", async () => {
    const anon = await startFtp(ROOT_DIR, { anonymous: true });
    try {
      const src = await FtpSource.connect({
        host: "127.0.0.1",
        port: anon.port,
        username: "",
        password: "",
        directory: "/tests/assets",
      });
      expect(await src.list()).toContain("base_vars.js");
      await src.close();
    } finally {
      await anon.close();
    }
  });
});

describe("selectFiles", () => {
  const Z = "Europe/Berlin";
  const last = DateTime.fromISO("2021-03-01T14:00", { zone: Z });

  test("minute files from the last record day onward, ascending", () => {
    const sel = selectFiles(["min210302.js", "min210228.js", "min210301.js"], last, Z);
    expect(sel.minuteFiles).toEqual(["min210301.js", "min210302.js"]);
  });

  test("non-matching minute names are ignored", () => {
    const sel = selectFiles(
      ["min_cur.js", "min_210301.js", "min_day.js", "minTEST.js", "min2103011.js"],
      last,
      Z,
    );
    expect(sel.minuteFiles).toEqual([]);
  });

  test("today's file is included", () => {
    const now = DateTime.now().setZone(Z);
    const today = `min${now.toFormat("yyMMdd")}.js`;
    const sel = selectFiles([today], now.minus({ hours: 1 }), Z);
    expect(sel.minuteFiles).toEqual([today]);
  });

  test("the last record day is taken in the configured zone", () => {
    // 2021-02-28T23:30Z = 2021-03-01 00:30 Berlin
    const sel = selectFiles(["min210228.js", "min210301.js"], DateTime.fromISO("2021-02-28T23:30:00Z"), Z);
    expect(sel.minuteFiles).toEqual(["min210301.js"]);
  });

  test("day files are always read; months.js is not", () => {
    const sel = selectFiles(["days.js", "months.js", "days_hist.js", "min_day.js", "base_vars.js"], last, Z);
    expect(sel.historyFiles).toEqual(["days.js", "days_hist.js"]);
    expect(sel.todayFiles).toEqual(["min_day.js"]);
  });
});
