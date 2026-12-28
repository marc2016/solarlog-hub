import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DateTime } from "luxon";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { openConfig } from "../src/config/open.ts";
import { buildInstallation, ValidationError } from "../src/config/schema.ts";
import { runImport } from "../src/import/runImport.ts";
import { createLogger } from "../src/log.ts";
import { HttpSource } from "../src/source/http.ts";
import { testSource } from "../src/source/test.ts";
import { SourceFileError } from "../src/source/types.ts";
import { memoryConfig } from "./memoryDatabase.ts";

const Z = "Europe/Berlin";
const BASE_VARS =
  'var WRInfo = new Array(1)\nWRInfo[0]=new Array("X","1",5000,0,"WR 1",1,null,null,null,0,null,1,0,1000,null)\n';
const minutes = (day: DateTime) => {
  const d = day.toFormat("dd.MM.yy");
  return `m[mi++]="${d} 12:10:00|100;110;900;300"\nm[mi++]="${d} 12:05:00|90;100;800;300"\n`;
};

/** A small web server; unlisted files answer with `missing`. */
class Site {
  files = new Map<string, string>();
  requests: string[] = [];
  missing: { status: number; body: string } = { status: 404, body: "gone" };
  private server!: Server;
  url = "";

  async start() {
    this.server = createServer((req, res) => {
      const name = req.url!.replace("/solar/", "");
      this.requests.push(name);
      const text = this.files.get(name);
      // Small devices send the same type for every file.
      res.writeHead(text === undefined ? this.missing.status : 200, { "content-type": "text/html" });
      res.end(Buffer.from(text ?? this.missing.body, "latin1"));
    });
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", r));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/solar/`;
  }
  stop() {
    if (!this.server.listening) return Promise.resolve();
    this.server.closeAllConnections();
    return new Promise((r) => this.server.close(r));
  }
}

const build = (source: unknown, extra = {}) =>
  buildInstallation({ name: "Nachbar", source, ...extra }, undefined, [], "1");
const urlError = (url: string) => {
  try {
    build({ type: "http", url });
  } catch (err) {
    return (err as ValidationError).fields["source.url"];
  }
  return undefined;
};

describe("settings", () => {
  test.each([
    ["http://10.0.0.5", "http://10.0.0.5/"],
    ["http://10.0.0.5/solar", "http://10.0.0.5/solar/"],
    ["https://example.org/pv/index.html?lang=de#x", "https://example.org/pv/"],
  ])("%s is stored as its folder", (url, folder) => {
    expect(build({ type: "http", url }).source).toEqual({ type: "http", url: folder });
  });

  test("invalid addresses", () => {
    expect(urlError("")).toMatch(/erforderlich/);
    expect(urlError("10.0.0.5")).toMatch(/http/);
    expect(urlError("file:///etc/passwd")).toMatch(/http/);
    expect(urlError("http://user:geheim@10.0.0.5/")).toMatch(/ohne Benutzer/);
  });

  test("observed is only stored when set", () => {
    const source = { type: "http", url: "http://10.0.0.5" };
    expect(build(source)).not.toHaveProperty("observed");
    expect(build(source, { observed: false })).not.toHaveProperty("observed");
    const observed = build(source, { observed: true });
    expect(observed.observed).toBe(true);
    expect(buildInstallation({}, observed, [], "1").observed).toBe(true);
    expect(buildInstallation({ observed: false }, observed, [], "1")).not.toHaveProperty("observed");
  });

  test("a config of version 3 is upgraded", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-http-"));
    const installation = { ...build({ type: "local", directory: "/d" }), plant: { feedInTariff: 8 } };
    writeFileSync(
      join(dir, "config.json"),
      JSON.stringify({ version: 3, databases: [], installations: [installation] }),
    );
    expect((await openConfig(dir, {})).store.installations).toEqual([installation]);
  });
});

describe("HttpSource", () => {
  const site = new Site();
  beforeEach(async () => {
    site.files = new Map([["base_vars.js", BASE_VARS]]);
    site.requests = [];
    site.missing = { status: 404, body: "gone" };
    await site.start();
  });
  afterEach(() => site.stop());

  test("finds minute files by date and stops after a month without one", async () => {
    site.files.set("min240620.js", "x").set("min240520.js", "x").set("min240101.js", "x");
    const names = await new HttpSource(site.url).list([{ from: "2000-01-01", to: "2024-06-21" }]);
    expect(names).toEqual(["base_vars.js", "min240620.js", "min240520.js"]);
    expect(site.requests).toHaveLength(4 + 33 + 31);
  });

  test("looks only at the days since the last import", async () => {
    await new HttpSource(site.url).list([{ from: "2024-02-29", to: "2024-03-01" }]);
    expect(site.requests.slice(4)).toEqual(["min240301.js", "min240229.js"]);
  });

  test("an older gap is looked for even after a long one without files", async () => {
    site.files.set("min240101.js", "x");
    const names = await new HttpSource(site.url).list([
      { from: "2024-01-01", to: "2024-01-01" },
      { from: "2024-04-01", to: "2024-05-10" },
    ]);
    expect(names).toContain("min240101.js");
  });

  test("a web page instead of 404 counts as missing", async () => {
    site.missing = { status: 200, body: "\n<!DOCTYPE html><html></html>" };
    const source = new HttpSource(site.url);
    expect(await source.list()).toEqual(["base_vars.js"]);
    await expect(source.read("days.js")).rejects.toBeInstanceOf(SourceFileError);
  });

  test("files are read as ISO-8859-1", async () => {
    site.files.set("base_vars.js", '"Süd"');
    expect(await new HttpSource(site.url).read("base_vars.js")).toBe('"Süd"');
  });

  test("a refused request ends the import instead of leaving a gap", async () => {
    site.missing = { status: 503, body: "busy" };
    await expect(new HttpSource(site.url).list()).rejects.toThrow(/HTTP 503/);
  });

  test("connection test", async () => {
    expect(await testSource({ type: "http", url: site.url })).toMatchObject({ ok: true, inverters: 1 });
    site.files.clear();
    expect(await testSource({ type: "http", url: site.url })).toMatchObject({
      ok: false,
      error: expect.stringContaining("base_vars.js nicht gefunden"),
    });
    await site.stop();
    expect(await testSource({ type: "http", url: site.url })).toMatchObject({
      ok: false,
      error: expect.stringContaining("is not reachable"),
    });
  });

  test("import, and the next one continues", async () => {
    const today = DateTime.now().setZone(Z).startOf("day");
    const file = (d: DateTime) => `min${d.toFormat("yyMMdd")}.js`;
    const [yesterday, before] = [today.minus({ days: 1 }), today.minus({ days: 2 })];
    site.files.set(file(before), minutes(before)).set(file(yesterday), minutes(yesterday));
    const { db, config } = memoryConfig("m");
    const logger = createLogger(false, { write: () => true } as never);
    const run = () => runImport(build({ type: "http", url: site.url }), [config], { zone: Z, logger });

    expect(await run()).toMatchObject({ filesRead: 2, databases: [{ error: null }] });
    expect(await db.lastRecord("Nachbar")).toEqual(yesterday.set({ hour: 12, minute: 10 }).toUTC());
    site.requests = [];
    await run();
    expect(site.requests).not.toContain(file(before));
  });
});
