import { createServer } from "node:net";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { RunImport } from "../src/import/scheduler.ts";
import { startFtp, type TestFtp } from "./ftpServer.ts";
import { ROOT_DIR } from "./helpers.ts";
import { importResult, influxInput, startTestApp, type TestApp } from "./appHelpers.ts";
import "./memoryDatabase.ts";
import { startInfluxStub, respondError, type InfluxStub } from "./influxStub.ts";

/** runImport that resolves when `release()` is called */
function controllableImport() {
  const pending: (() => void)[] = [];
  const run: RunImport = () =>
    new Promise((resolve) => {
      pending.push(() => resolve(importResult(3, 1440)));
    });
  return { run, releaseAll: () => pending.splice(0).forEach((r) => r()), pending };
}

const ftpInstallation = {
  name: "Dach",
  source: { type: "ftp", host: "10.0.0.5", directory: "/", username: "u", password: "secret" },
};

describe("configuration API", () => {
  let t: TestApp;
  let imports: ReturnType<typeof controllableImport>;
  beforeEach(async () => {
    imports = controllableImport();
    t = await startTestApp(imports.run);
  });
  afterEach(async () => {
    imports.releaseAll();
    await t.close();
  });

  test("create, list, get without secrets", async () => {
    const created = await t.api({ method: "POST", url: "/api/installations", payload: ftpInstallation });
    expect(created.statusCode).toBe(201);
    const body = created.json();
    expect(body).toMatchObject({
      name: "Dach",
      enabled: true,
      intervalSeconds: 600,
      source: { port: 21, passwordSet: true },
    });
    expect(created.body).not.toContain("secret");
    const list = await t.api({ url: "/api/installations" });
    expect(list.json()).toHaveLength(1);
    expect(list.body).not.toContain("secret");
    const one = await t.api({ url: `/api/installations/${body.id}` });
    expect(one.json().source.passwordSet).toBe(true);
    expect(t.store.getInstallation(body.id)!.source).toMatchObject({ password: "secret" });
  });

  test("validation errors per field", async () => {
    const res = await t.api({
      method: "POST",
      url: "/api/installations",
      payload: { name: "", intervalSeconds: 10, source: { type: "ftp" } },
    });
    expect(res.statusCode).toBe(400);
    expect(Object.keys(res.json().fields).sort()).toEqual(["intervalSeconds", "name", "source.host"]);
    expect(t.store.installations).toHaveLength(0);
  });

  test("saving without touching the password keeps it", async () => {
    const { id } = (
      await t.api({ method: "POST", url: "/api/installations", payload: ftpInstallation })
    ).json();
    const res = await t.api({
      method: "PUT",
      url: `/api/installations/${id}`,
      payload: { intervalSeconds: 300 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().warning).toBeUndefined();
    expect(t.store.getInstallation(id)).toMatchObject({
      intervalSeconds: 300,
      source: { password: "secret" },
    });
  });

  test("rename returns the system tag warning", async () => {
    const { id } = (
      await t.api({
        method: "POST",
        url: "/api/installations",
        payload: { ...ftpInstallation, name: "PV-Anlage" },
      })
    ).json();
    const res = await t.api({ method: "PUT", url: `/api/installations/${id}`, payload: { name: "Dach" } });
    expect(res.json()).toMatchObject({ name: "Dach" });
    expect(res.json().warning).toContain('system="Dach"');
    expect(res.json().warning).toContain('system="PV-Anlage"');
  });

  test("delete returns 204, removes it and stops scheduling", async () => {
    const { id } = (
      await t.api({ method: "POST", url: "/api/installations", payload: ftpInstallation })
    ).json();
    expect(t.scheduler.status(id)).toBeDefined();
    expect((await t.api({ method: "DELETE", url: `/api/installations/${id}` })).statusCode).toBe(204);
    expect((await t.api({ url: "/api/installations" })).json()).toEqual([]);
    expect(t.scheduler.status(id)).toBeUndefined();
  });

  test("unknown ids are 404", async () => {
    expect((await t.api({ url: "/api/installations/nope" })).statusCode).toBe(404);
    expect(
      (await t.api({ method: "PUT", url: "/api/installations/nope", payload: { name: "x" } })).statusCode,
    ).toBe(404);
    expect((await t.api({ method: "DELETE", url: "/api/installations/nope" })).statusCode).toBe(404);
    expect((await t.api({ url: "/api/installations/nope/status" })).statusCode).toBe(404);
    expect((await t.api({ method: "POST", url: "/api/installations/nope/import" })).statusCode).toBe(404);
  });

  test("databases: create, list, change, delete; the token is write-only", async () => {
    expect((await t.api({ url: "/api/databases" })).json()).toEqual([]);
    const created = await t.api({
      method: "POST",
      url: "/api/databases",
      payload: influxInput("http://influxdb:8086/", { token: "geheim" }),
    });
    expect(created.statusCode).toBe(201);
    const { id } = created.json();
    const stored = {
      id,
      type: "influxdb2",
      name: "InfluxDB",
      enabled: true,
      settings: { url: "http://influxdb:8086", org: "home", bucket: "solar" },
      secretsSet: ["token"],
    };
    expect(created.json()).toEqual(stored);
    expect((await t.api({ url: "/api/databases" })).json()).toEqual([stored]);

    const url = `/api/databases/${id}`;
    const put = await t.api({ method: "PUT", url, payload: { settings: { bucket: "solar2" } } });
    expect(put.json().settings).toEqual({ url: "http://influxdb:8086", org: "home", bucket: "solar2" });
    expect(put.body).not.toContain("geheim");
    expect(t.store.databases[0]!.settings.token).toBe("geheim");

    const bad = await t.api({ method: "PUT", url, payload: { settings: { url: "influxdb:8086" } } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().fields).toHaveProperty(["settings.url"]);
    const retyped = await t.api({ method: "PUT", url, payload: { type: "memory" } });
    expect(retyped.json().fields).toHaveProperty("type");

    expect((await t.api({ method: "DELETE", url })).statusCode).toBe(204);
    for (const method of ["GET", "PUT", "DELETE"] as const)
      expect((await t.api({ method, url, payload: method === "PUT" ? {} : undefined })).statusCode).toBe(404);
  });

  test("another registered database type works through the same API", async () => {
    const types = (await t.api({ url: "/api/database-types" })).json();
    expect(types.map((x: { type: string }) => x.type)).toEqual(["influxdb2", "memory"]);
    expect(types[1].fields[0]).toEqual({ key: "file", label: "Datei", kind: "text", required: true });
    const payload = { type: "memory", name: "Zweite", settings: { file: "x", key: "falsch" } };
    const created = (await t.api({ method: "POST", url: "/api/databases", payload })).json();
    expect(created).toMatchObject({ settings: { file: "x" }, secretsSet: ["key"] });
    const tested = await t.api({
      method: "POST",
      url: "/api/databases/test",
      payload: { databaseId: created.id, settings: { file: "x" } },
    });
    expect(tested.json()).toEqual({ ok: false, error: "Schlüssel falsch" }); // the stored key was used
    const unknown = await t.api({
      method: "POST",
      url: "/api/databases",
      payload: { type: "foo", name: "F" },
    });
    expect(unknown.json().fields).toHaveProperty("type");
  });
});

describe("status and manual import", () => {
  let t: TestApp;
  let imports: ReturnType<typeof controllableImport>;
  beforeEach(async () => {
    imports = controllableImport();
    t = await startTestApp(imports.run);
  });
  afterEach(async () => {
    imports.releaseAll();
    await t.close();
  });

  test("invalid JSON is 400", async () => {
    const res = await t.api({
      method: "POST",
      url: "/api/installations",
      headers: { "content-type": "application/json" },
      payload: "{nope",
    });
    expect(res.statusCode).toBe(400);
  });

  test("refill: 202, 404, and 409 during an import", async () => {
    const payload = { ...ftpInstallation, enabled: false };
    const { id } = (await t.api({ method: "POST", url: "/api/installations", payload })).json();
    const post = (path: string) => t.api({ method: "POST", url: `/api/installations/${path}` });
    expect((await post("nope/refill")).statusCode).toBe(404);
    const started = await post(`${id}/refill`);
    expect(started.statusCode).toBe(202);
    expect(started.json()).toMatchObject({ running: true, refilling: true });
    await t.scheduler.idle(id);
    const status = (await t.api({ url: `/api/installations/${id}/status` })).json();
    expect(status.lastRefill.databases[0]).toMatchObject({ gapDays: 3, filledDays: 1 });
    await post(`${id}/import`);
    expect((await post(`${id}/refill`)).statusCode).toBe(409);
  });

  test("202, 409 and status shape", async () => {
    const { id } = (
      await t.api({
        method: "POST",
        url: "/api/installations",
        payload: { ...ftpInstallation, enabled: false },
      })
    ).json();
    const first = await t.api({ method: "POST", url: `/api/installations/${id}/import` });
    expect(first.statusCode).toBe(202);
    expect(first.json()).toMatchObject({ id, name: "Dach", running: true, lastRun: null });
    // A JSON content type with an empty body (typical for scripts) is accepted too.
    const again = await t.api({
      method: "POST",
      url: `/api/installations/${id}/import`,
      headers: { "content-type": "application/json" },
    });
    expect(again.statusCode).toBe(409);
    expect(imports.pending).toHaveLength(1);
    imports.releaseAll();
    await t.scheduler.idle(id);
    const status = (await t.api({ url: `/api/installations/${id}/status` })).json();
    expect(status).toMatchObject({
      running: false,
      lastRun: { result: "success", filesRead: 3, pointsWritten: 1440 },
      nextRunAt: null,
    });
    const all = (await t.api({ url: "/api/status" })).json();
    expect(Object.keys(all)).toEqual([id]);
  });

  test("status requires a session", async () => {
    expect((await t.app.inject({ url: "/api/status" })).statusCode).toBe(401);
  });
});

describe("connection tests", () => {
  let t: TestApp;
  let ftp: TestFtp;
  let stub: InfluxStub;
  beforeEach(async () => {
    t = await startTestApp(async () => importResult());
    ftp = await startFtp(ROOT_DIR, { user: "solar", password: "pw" });
    stub = await startInfluxStub();
  });
  afterEach(async () => {
    await t.close();
    await ftp.close();
    await stub.close();
  });

  const src = (extra = {}) => ({
    type: "ftp",
    host: "127.0.0.1",
    port: ftp.port,
    username: "solar",
    password: "pw",
    directory: "/tests/groups",
    ...extra,
  });

  test("FTP ok: base_vars.js found with inverter count", async () => {
    const res = await t.api({ method: "POST", url: "/api/installations/test", payload: { source: src() } });
    expect(res.json()).toMatchObject({ ok: true, baseVarsFound: true, inverters: 15 });
    expect(res.json().message).toBe("Verbunden – base_vars.js gefunden, 15 Wechselrichter");
    expect(t.store.installations).toHaveLength(0);
  });

  test("FTP directory without base_vars.js", async () => {
    const res = await t.api({
      method: "POST",
      url: "/api/installations/test",
      payload: { source: src({ directory: "/src" }) },
    });
    expect(res.json()).toMatchObject({ ok: true, baseVarsFound: false, inverters: null });
  });

  test("wrong FTP password", async () => {
    const res = await t.api({
      method: "POST",
      url: "/api/installations/test",
      payload: { source: src({ password: "falsch" }) },
    });
    expect(res.json().ok).toBe(false);
    expect(res.json().error).toMatch(/login|incorrect|530/i);
  });

  test("stored password is used when the form leaves it out", async () => {
    const inst = await t.store.createInstallation({ name: "Dach", enabled: false, source: src() });
    const { password: _pw, ...withoutPassword } = src();
    const res = await t.api({
      method: "POST",
      url: "/api/installations/test",
      payload: { installationId: inst.id, source: withoutPassword },
    });
    expect(res.json()).toMatchObject({ ok: true, inverters: 15 });
  });

  test("server that never answers times out", async () => {
    const silent = createServer(() => {}); // accepts connections, never sends the FTP greeting
    await new Promise<void>((r) => silent.listen(0, "127.0.0.1", r));
    const port = (silent.address() as { port: number }).port;
    try {
      const res = await t.api({
        method: "POST",
        url: "/api/installations/test",
        payload: { source: src({ port }) },
      });
      expect(res.json()).toEqual({ ok: false, error: "Keine Antwort innerhalb von 3 s" });
    } finally {
      silent.close();
    }
  }, 10_000);

  test("local source", async () => {
    const res = await t.api({
      method: "POST",
      url: "/api/installations/test",
      payload: { source: { type: "local", directory: `${ROOT_DIR}/tests/assets` } },
    });
    expect(res.json()).toMatchObject({ ok: true, inverters: 2 });
  });

  test("validation errors are returned before testing", async () => {
    const res = await t.api({
      method: "POST",
      url: "/api/installations/test",
      payload: { source: { type: "ftp" } },
    });
    expect(res.statusCode).toBe(400);
  });

  test("influx ok", async () => {
    const res = await t.api({
      method: "POST",
      url: "/api/databases/test",
      payload: influxInput(stub.url),
    });
    expect(res.json()).toMatchObject({ ok: true });
    expect(stub.requests.find((r) => r.path === "/api/v2/write")!.body).toBe("");
  });

  test("influx token without write access", async () => {
    stub.handlers.set("/api/v2/write", (_r, res) =>
      respondError(res, 403, "insufficient permissions for write"),
    );
    const res = await t.api({
      method: "POST",
      url: "/api/databases/test",
      payload: influxInput(stub.url),
    });
    expect(res.json()).toEqual({ ok: false, error: 'Keine Schreibrechte für Bucket "solar"' });
  });

  test("influx stored token is used when left out", async () => {
    const { id } = await t.store.createDatabase(influxInput(stub.url, { token: "stored" }));
    const payload = { databaseId: id, settings: { url: stub.url, org: "home", bucket: "solar" } };
    await t.api({ method: "POST", url: "/api/databases/test", payload });
    expect(stub.requests.at(-1)!.auth).toBe("Token stored");
  });

  test("unreachable and silent databases are reported", async () => {
    const test_ = async (url: string) =>
      (await t.api({ method: "POST", url: "/api/databases/test", payload: influxInput(url) })).json();
    expect((await test_("http://127.0.0.1:1")).ok).toBe(false);
    stub.handlers.set("/health", () => {}); // never answers
    expect(await test_(stub.url)).toEqual({ ok: false, error: "Keine Antwort innerhalb von 3 s" });
  });
});

const REAL = process.env.INFLUX_TEST_URL;
describe.skipIf(!REAL)("connection test against a real InfluxDB 2", () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await startTestApp(async () => importResult());
  });
  afterEach(async () => t.close());
  const test_ = (settings: Record<string, string | undefined>) =>
    t.api({ method: "POST", url: "/api/databases/test", payload: { type: "influxdb2", settings } });

  test("admin token ok", async () => {
    expect(
      (await test_({ url: REAL, org: "home", bucket: "solar", token: process.env.INFLUX_TEST_TOKEN })).json(),
    ).toMatchObject({ ok: true });
  });
  test("read-only token", async () => {
    expect(
      (
        await test_({ url: REAL, org: "home", bucket: "solar", token: process.env.INFLUX_TEST_RO_TOKEN })
      ).json(),
    ).toEqual({
      ok: false,
      error: 'Keine Schreibrechte für Bucket "solar"',
    });
  });
  test("bad token", async () => {
    expect((await test_({ url: REAL, org: "home", bucket: "solar", token: "nope" })).json()).toEqual({
      ok: false,
      error: "Token ungültig oder fehlt",
    });
  });
  test("missing bucket", async () => {
    expect(
      (await test_({ url: REAL, org: "home", bucket: "nope", token: process.env.INFLUX_TEST_TOKEN })).json()
        .error,
    ).toMatch(/nicht gefunden/);
  });
});
