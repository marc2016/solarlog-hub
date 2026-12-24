import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InjectOptions } from "fastify";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { UserStore } from "../src/users.ts";
import { importResult, startTestApp, type TestApp } from "./appHelpers.ts";

const HEADERS = { host: "localhost:8080", origin: "http://localhost:8080" };
const PASSWORD = "sonnenschein";

let t: TestApp;
let imports: number;
beforeEach(async () => {
  imports = 0;
  t = await startTestApp(async () => (imports++, importResult()));
});
afterEach(() => t.close());

const login = (username: string, password: string) =>
  t.app.inject({ method: "POST", url: "/api/login", headers: HEADERS, payload: { username, password } });

/** Requests with the session of a user. */
async function as(username: string, password = PASSWORD) {
  const res = await login(username, password);
  expect(res.statusCode).toBe(204);
  const cookie = `sid=${res.cookies.find((c) => c.name === "sid")!.value}`;
  return (opts: InjectOptions) => t.app.inject({ ...opts, headers: { ...HEADERS, cookie } });
}
const create = (name: string, role: "read" | "write", password = PASSWORD) =>
  t.api({ method: "POST", url: "/api/users", payload: { name, role, password } });

describe("login", () => {
  test("admin and stored users, names without regard to case", async () => {
    await create("Änne", "read");
    expect((await login("Admin", "pw")).statusCode).toBe(204);
    expect((await login("änne", PASSWORD)).statusCode).toBe(204);
    const session = await (await as("Änne"))({ url: "/api/session" });
    expect(session.json().user).toEqual({ name: "Änne", role: "read" });
  });

  test("wrong password, unknown user and foreign passwords look the same", async () => {
    await create("anna", "read");
    for (const [name, password] of [
      ["anna", "falsch"],
      ["niemand", PASSWORD],
      ["anna", "pw"],
      ["", "pw"],
    ] as const) {
      const res = await login(name, password);
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ error: "Benutzername oder Passwort falsch" });
    }
  });

  test("parallel attempts are limited too", async () => {
    await create("anna", "read");
    const codes = (await Promise.all(Array.from({ length: 12 }, () => login("anna", "falsch")))).map(
      (r) => r.statusCode,
    );
    expect(codes.filter((c) => c === 401)).toHaveLength(5);
    expect(codes.filter((c) => c === 429)).toHaveLength(7);
  });

  test("an own login does not reset the failures of another user", async () => {
    await create("anna", "read");
    for (let i = 0; i < 4; i++) await login("admin", "falsch");
    expect((await login("anna", PASSWORD)).statusCode).toBe(204);
    expect((await login("admin", "falsch")).statusCode).toBe(401);
    expect((await login("admin", "pw")).statusCode).toBe(429);
  });
});

describe("roles", () => {
  test("a reader sees everything but the users and changes nothing", async () => {
    await create("anna", "read");
    const source = { type: "local", directory: "/x" };
    const { id } = await t.store.createInstallation({ name: "Dach", enabled: false, source });
    const before = readFileSync(t.store.path, "utf8");
    const anna = await as("anna");
    for (const url of ["/api/installations", `/api/installations/${id}`, "/api/databases", "/api/status"])
      expect((await anna({ url })).statusCode, url).toBe(200);

    const denied: InjectOptions[] = [
      { method: "POST", url: "/api/installations", payload: { name: "Neu", source } },
      { method: "PUT", url: `/api/installations/${id}`, payload: { name: "Neu" } },
      { method: "PUT", url: `/%61pi/installations/${id}`, payload: { name: "Neu" } },
      { method: "DELETE", url: `/api/installations/${id}` },
      { method: "POST", url: `/api/installations/${id}/import` },
      { method: "POST", url: "/api/installations/test", payload: { source } },
      { method: "POST", url: "/api/databases", payload: {} },
      { method: "DELETE", url: "/api/databases/x" },
      { url: "/api/users" },
      { method: "HEAD", url: "/api/users" },
      { url: "/api/%75sers" },
      { method: "POST", url: "/api/users", payload: { name: "eva", role: "write", password: PASSWORD } },
      { method: "PUT", url: "/api/users/admin", payload: {} },
    ];
    for (const opts of denied)
      expect((await anna(opts)).statusCode, `${opts.method} ${String(opts.url)}`).toBe(403);
    expect(readFileSync(t.store.path, "utf8")).toBe(before);
    expect(imports).toBe(0);
    expect((await anna({ method: "POST", url: "/api/logout" })).statusCode).toBe(204);
    expect((await anna({ url: "/api/installations" })).statusCode).toBe(401);
  });

  test("a writer may change plants and users", async () => {
    await create("bert", "write");
    const bert = await as("bert");
    const payload = { name: "Dach", enabled: false, source: { type: "local", directory: "/x" } };
    expect((await bert({ method: "POST", url: "/api/installations", payload })).statusCode).toBe(201);
    expect((await bert({ url: "/api/users" })).statusCode).toBe(200);
  });

  test("changed roles and deleted users take effect at once", async () => {
    const { id } = (await create("bert", "write")).json();
    const bert = await as("bert");
    const url = `/api/users/${id}`;
    await t.api({ method: "PUT", url, payload: { role: "read" } });
    expect((await bert({ url: "/api/users" })).statusCode).toBe(403);
    expect((await bert({ url: "/api/installations" })).statusCode).toBe(200);
    expect((await t.api({ method: "DELETE", url })).statusCode).toBe(204);
    expect((await bert({ url: "/api/installations" })).statusCode).toBe(401);
    expect((await login("bert", PASSWORD)).statusCode).toBe(401);
  });
});

describe("user management", () => {
  test("passwords and hashes stay out of answers, the file holds only hashes", async () => {
    const created = await create("anna", "read");
    expect(created.statusCode).toBe(201);
    expect(created.json()).toEqual({ id: expect.any(String), name: "anna", role: "read" });
    const list = await t.api({ url: "/api/users" });
    expect(list.json()).toEqual([
      { id: "admin", name: "admin", role: "write", builtIn: true },
      created.json(),
    ]);
    const path = join(t.dataDir, "users.json");
    const file = readFileSync(path, "utf8");
    expect(file).toContain("anna");
    expect(file).not.toContain(PASSWORD);
    expect(statSync(path).mode & 0o777).toBe(0o600);

    const reopened = await UserStore.open(t.dataDir);
    expect(await reopened.authenticate("anna", PASSWORD)).toEqual(created.json());
  });

  test("invalid input is reported per field", async () => {
    await create("anna", "read");
    for (const name of ["", "Admin", " ANNA ", "x".repeat(65)])
      expect(Object.keys((await create(name, "read")).json().fields), name).toEqual(["name"]);
    expect((await create("eva", "read", "kurz")).json().fields).toHaveProperty("password");
    const bad = await t.api({ method: "POST", url: "/api/users", payload: { role: "root" } });
    expect(bad.statusCode).toBe(400);
    expect(Object.keys(bad.json().fields).sort()).toEqual(["name", "password", "role"]);
  });

  test("a left-out password stays, a new one ends the other sessions", async () => {
    const { id } = (await create("bert", "write")).json();
    const url = `/api/users/${id}`;
    const here = await as("bert");
    const there = await as("bert");
    expect((await here({ method: "PUT", url, payload: { name: "Berta" } })).json().name).toBe("Berta");
    expect((await there({ url: "/api/session" })).json().user.name).toBe("Berta");
    await here({ method: "PUT", url, payload: { password: "neues-passwort" } });
    expect((await here({ url: "/api/session" })).statusCode).toBe(200);
    expect((await there({ url: "/api/session" })).statusCode).toBe(401);
    expect((await login("berta", PASSWORD)).statusCode).toBe(401);
    expect((await login("berta", "neues-passwort")).statusCode).toBe(204);
  });

  test("admin and the own account are protected, unknown ids are 404", async () => {
    const { id } = (await create("bert", "write")).json();
    const bert = await as("bert");
    const codes = async (id: string) => [
      (await bert({ method: "PUT", url: `/api/users/${id}`, payload: { role: "read" } })).statusCode,
      (await bert({ method: "DELETE", url: `/api/users/${id}` })).statusCode,
    ];
    expect(await codes("admin")).toEqual([409, 409]);
    expect(await codes(id)).toEqual([409, 409]);
    expect(await codes("nope")).toEqual([404, 404]);
    expect((await bert({ url: "/api/users" })).json()).toHaveLength(2);
  });

  test("a damaged file stops the start and is kept", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-users-"));
    const path = join(dir, "users.json");
    writeFileSync(path, '{"version":1,"users":[{"name":"x"}]}');
    await expect(UserStore.open(dir)).rejects.toThrow(/users\.json: user 1 is incomplete/);
    expect(readFileSync(path, "utf8")).toContain('"x"');
  });
});
