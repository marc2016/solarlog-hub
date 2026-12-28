import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InjectOptions } from "fastify";
import { DateTime } from "luxon";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { registerShareRoutes } from "../src/http/routes/shares.ts";
import { LiveData } from "../src/live.ts";
import { ShareStore } from "../src/shares.ts";
import { importResult, influxInput, startTestApp, type TestApp } from "./appHelpers.ts";
import { startInfluxStub, type InfluxStub } from "./influxStub.ts";

const Z = "Europe/Berlin";
const HEADERS = { host: "localhost:8080", origin: "http://localhost:8080" };
let now: DateTime;
let t: TestApp;
let stub: InfluxStub;
let shares: ShareStore;
let id: string;

beforeEach(async () => {
  now = DateTime.fromISO("2026-12-27T12:00:00", { zone: Z });
  stub = await startInfluxStub();
  shares = await ShareStore.open(mkdtempSync(join(tmpdir(), "sl-shares-")));
  const live = new LiveData(Z, 0, () => now);
  t = await startTestApp(
    async () => importResult(),
    (app, store) => registerShareRoutes(app, { store, shares, live, timezone: Z }),
  );
  await t.store.createDatabase(influxInput(stub.url));
  const source = { type: "ftp", host: "10.1.2.3", username: "solar", password: "geheim", directory: "/" };
  const plant = { latitude: 51.5, longitude: 7.2, feedInTariff: 8, cost: 12500 };
  id = (await t.store.createInstallation({ name: "Dach", enabled: false, source, plant })).id;
});
afterEach(async () => {
  await t.close();
  await stub.close();
});

const create = (extra: Record<string, unknown> = {}) =>
  t.api({
    method: "POST",
    url: "/api/shares",
    payload: { installationId: id, name: "Oma", expiresOn: "2026-12-31", ...extra },
  });
/** A visitor without a session. */
const visit = (path: string, opts: InjectOptions = {}) =>
  t.app.inject({ url: `/api/public/${path}`, headers: { host: "localhost:8080" }, ...opts });

describe("public values", () => {
  test("name and values without a session, and nothing private", async () => {
    const { token } = (await create()).json();
    const res = await visit(token);
    expect(res.json()).toEqual({ name: "Dach", timezone: Z });
    expect(res.headers["cache-control"]).toBe("no-store");
    stub.queryRows = [
      { _time: "2026-12-27T10:00:00Z", _field: "Pac", _value: "3000", inverter: "WR 1", group: "nogroup" },
      { _time: "2026-12-27T10:00:00Z", _field: "Eday", _value: "9000", inverter: "WR 1", group: "nogroup" },
    ];
    expect((await visit(`${token}/live`)).json().totalPac).toBe(3000);
    for (const path of ["live", "power?date=2026-12-26", "yield", "history"]) {
      const answer = await visit(`${token}/${path}`);
      expect(answer.statusCode, path).toBe(200);
      expect(answer.headers["cache-control"]).toBe("no-store");
      expect(answer.body).not.toMatch(new RegExp(`${id}|10\\.1\\.2\\.3|geheim|51\\.5|12500`));
    }
    expect((await visit(`${token}/power?date=gestern`)).statusCode).toBe(400);
    for (const path of ["revenue", "weather", "forecast", "coverage", "comparison", "status"])
      expect((await visit(`${token}/${path}`)).statusCode, path).toBe(404);
  });

  test("database errors do not reveal addresses", async () => {
    const { token } = (await create()).json();
    await stub.close();
    const res = await visit(`${token}/live`);
    expect(res.statusCode).toBe(502);
    expect(res.json()).toEqual({ error: "Die Daten sind gerade nicht verfügbar" });
    stub = await startInfluxStub();
  });

  test("a link opens nothing else", async () => {
    const { token } = (await create()).json();
    for (const path of ["../installations", "%2e%2e/installations", `${token}/../../installations`]) {
      const res = await visit(path);
      expect([401, 404], path).toContain(res.statusCode);
      expect(res.body).not.toContain("Dach");
    }
    expect((await t.app.inject({ url: "/api/shares" })).statusCode).toBe(401);
    for (const method of ["POST", "PUT", "DELETE"] as const)
      expect((await visit(token, { method, headers: HEADERS })).statusCode, method).toBe(401);
  });
});

describe("link for all installations", () => {
  const add = (name: string, extra: Record<string, unknown> = {}) =>
    t.store.createInstallation({
      name,
      enabled: false,
      source: { type: "local", directory: "/x" },
      ...extra,
    });

  test("shows the own plants, also later ones, but no observed ones", async () => {
    const observed = await add("Nachbar", { observed: true });
    const created = (await create({ installationId: null })).json();
    expect(created).toMatchObject({ installationId: null, installation: null });
    const barn = await add("Scheune");
    const { token } = created;
    expect((await visit(token)).json()).toEqual({
      timezone: Z,
      plants: [
        { id, name: "Dach" },
        { id: barn.id, name: "Scheune" },
      ],
    });
    for (const path of ["live", "power", "yield", "history"]) {
      expect((await visit(`${token}/plants/${barn.id}/${path}`)).statusCode, path).toBe(200);
      expect((await visit(`${token}/plants/${observed.id}/${path}`)).statusCode, path).toBe(404);
      expect((await visit(`${token}/${path}`)).statusCode, path).toBe(404);
    }
    expect((await t.api({ url: "/api/shares" })).json()).toHaveLength(1);
    await t.api({ method: "DELETE", url: `/api/installations/${id}` });
    expect((await visit(token)).json().plants).toEqual([{ id: barn.id, name: "Scheune" }]);
    now = DateTime.fromISO("2027-01-01T00:00:00", { zone: Z });
    expect((await visit(`${token}/plants/${barn.id}/live`)).statusCode).toBe(404);
  });

  test("only on request, and the link of one plant does not open the others", async () => {
    expect((await create({ installationId: undefined })).statusCode).toBe(404);
    expect(shares.list).toEqual([]);
    const barn = await add("Scheune");
    const { token } = (await create()).json();
    for (const plant of [barn.id, id])
      expect((await visit(`${token}/plants/${plant}/live`)).statusCode).toBe(404);
  });
});

describe("expiry and revoking", () => {
  test("valid until the end of the last day", async () => {
    const { token } = (await create()).json();
    now = DateTime.fromISO("2026-12-31T23:59:59", { zone: Z });
    expect((await visit(token)).statusCode).toBe(200);
    now = DateTime.fromISO("2027-01-01T00:00:00", { zone: Z });
    const expired = await visit(token);
    expect(expired.statusCode).toBe(404);
    expect((await visit(`${token}/live`)).statusCode).toBe(404);
    expect(expired.body).toBe((await visit("unknown")).body);
    expect((await t.api({ url: "/api/shares" })).json()).toMatchObject([{ name: "Oma", expired: true }]);
  });

  test("unlimited only on request, invalid input is refused", async () => {
    for (const expiresOn of [undefined, "", "2026-02-30", "31.12.2026", "2026-12-26", 30])
      expect((await create({ expiresOn })).json().fields, String(expiresOn)).toHaveProperty("expiresOn");
    expect((await create({ name: "x".repeat(65) })).json().fields).toHaveProperty("name");
    expect((await create({ installationId: "x" })).statusCode).toBe(404);
    expect(shares.list).toEqual([]);
    expect((await create({ expiresOn: "2026-12-27" })).statusCode).toBe(201);
    const { token } = (await create({ expiresOn: null })).json();
    now = now.plus({ years: 50 });
    expect((await visit(token)).statusCode).toBe(200);
  });

  test("revoking one link leaves the others", async () => {
    const oma = (await create()).json();
    const tenant = (await create({ name: "Mieter" })).json();
    expect((await t.api({ method: "DELETE", url: `/api/shares/${oma.id}` })).statusCode).toBe(204);
    expect((await t.api({ method: "DELETE", url: `/api/shares/${oma.id}` })).statusCode).toBe(404);
    expect((await visit(oma.token)).statusCode).toBe(404);
    expect((await visit(tenant.token)).statusCode).toBe(200);
  });

  test("deleting the installation removes its links", async () => {
    const { token } = (await create()).json();
    await t.api({ method: "DELETE", url: `/api/installations/${id}` });
    expect((await visit(token)).statusCode).toBe(404);
    await vi.waitFor(() => expect(shares.list).toEqual([]));
  });
});

test("readers can neither see nor change links", async () => {
  await create();
  const user = { name: "anna", role: "read", password: "sonnenschein" };
  await t.api({ method: "POST", url: "/api/users", payload: user });
  const login = await t.app.inject({
    method: "POST",
    url: "/api/login",
    headers: HEADERS,
    payload: { username: "anna", password: "sonnenschein" },
  });
  const headers = { ...HEADERS, cookie: `sid=${login.cookies.find((c) => c.name === "sid")!.value}` };
  const [share] = shares.list;
  for (const opts of [
    { url: "/api/shares" },
    { url: "/api/%73hares" },
    { method: "POST", url: "/api/shares", payload: { installationId: id, expiresOn: null } },
    { method: "DELETE", url: `/api/shares/${share!.id}` },
  ] as InjectOptions[])
    expect((await t.app.inject({ ...opts, headers })).statusCode, String(opts.url)).toBe(403);
  expect(shares.list).toHaveLength(1);
});

describe("ShareStore", () => {
  test("survives a restart in a private file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-shares-"));
    const share = await (await ShareStore.open(dir)).create("a", { expiresOn: null }, "2026-12-27");
    expect(share.token).toMatch(/^[\w-]{43}$/);
    expect(statSync(join(dir, "shares.json")).mode & 0o777).toBe(0o600);
    expect((await ShareStore.open(dir)).byToken(share.token)).toEqual(share);
  });

  test("an unreadable file stops the start and stays", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-shares-"));
    const path = join(dir, "shares.json");
    writeFileSync(path, '{"version":1,"shares":[{"token":"x"}]}');
    await expect(ShareStore.open(dir)).rejects.toThrow(/shares\.json/);
    expect(readFileSync(path, "utf8")).toContain('"token":"x"');
  });
});
