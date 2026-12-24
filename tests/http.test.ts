import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, test } from "vitest";
import { buildApp } from "../src/http/app.ts";
import { Auth, FAILED_LOGIN_WINDOW_MS } from "../src/http/auth.ts";
import { createLogger } from "../src/log.ts";

const logger = createLogger(false, { write: () => true } as never);
const ORIGIN = { origin: "http://localhost:8080" };

function webDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "sl-web-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>UI</title>");
  writeFileSync(join(dir, "app.js"), "console.log(1)");
  return dir;
}

let app: FastifyInstance;
afterEach(async () => app?.close());

async function make(password: string | null = "geheim", routes?: (a: FastifyInstance) => void) {
  app = await buildApp({ logger, adminPassword: password ?? undefined, webDir: webDir(), routes });
  return app;
}

async function login(a: FastifyInstance, password = "geheim", headers: Record<string, string> = ORIGIN) {
  return a.inject({
    method: "POST",
    url: "/api/login",
    headers: { host: "localhost:8080", ...headers },
    payload: { password },
  });
}
const cookieOf = (res: { cookies: { name: string; value: string }[] }) => {
  const c = res.cookies.find((x) => x.name === "sid");
  return c ? `sid=${c.value}` : "";
};

describe("app basics", () => {
  test("/health without a session", async () => {
    const res = await (await make()).inject("/health");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  test("deep link returns the UI, static files load without a session", async () => {
    const a = await make();
    const deep = await a.inject("/installations/abc");
    expect(deep.statusCode).toBe(200);
    expect(deep.body).toContain("<title>UI</title>");
    expect((await a.inject("/app.js")).body).toBe("console.log(1)");
    expect((await a.inject("/")).body).toContain("<title>UI</title>");
  });

  test("unknown /api route is 404 (with session)", async () => {
    const a = await make();
    const cookie = cookieOf(await login(a));
    const res = await a.inject({ url: "/api/unknown", headers: { cookie } });
    expect(res.statusCode).toBe(404);
  });
});

describe("admin auth", () => {
  test("password not set: UI and API answer 503, health stays up", async () => {
    const a = await make(null);
    const ui = await a.inject("/");
    expect(ui.statusCode).toBe(503);
    expect(ui.body).toContain("ADMIN_PASSWORD");
    expect((await a.inject("/api/installations")).statusCode).toBe(503);
    expect((await login(a, "x")).statusCode).toBe(503);
    expect((await a.inject("/health")).statusCode).toBe(200);
  });

  test("correct password creates a session cookie", async () => {
    const a = await make(null, (x) => x.get("/api/installations", async () => []));
    await a.close();
    const b = await make("geheim", (x) => x.get("/api/installations", async () => []));
    const res = await login(b);
    expect(res.statusCode).toBe(204);
    const sid = res.cookies.find((c) => c.name === "sid")!;
    expect(sid).toMatchObject({ httpOnly: true, sameSite: "Strict", path: "/", maxAge: 604800 });
    expect(sid.secure).toBeFalsy();
    const ok = await b.inject({ url: "/api/installations", headers: { cookie: cookieOf(res) } });
    expect(ok.statusCode).toBe(200);
    expect((await b.inject({ url: "/api/session", headers: { cookie: cookieOf(res) } })).json()).toEqual({
      authenticated: true,
      timezone: "Europe/Berlin",
      user: { name: "admin", role: "write" },
    });
  });

  test("secure cookie behind an HTTPS proxy", async () => {
    app = await buildApp({ logger, adminPassword: "geheim", trustProxy: true });
    const res = await app.inject({
      method: "POST",
      url: "/api/login",
      headers: { host: "solar.example", origin: "https://solar.example", "x-forwarded-proto": "https" },
      payload: { password: "geheim" },
    });
    expect(res.statusCode).toBe(204);
    expect(res.cookies.find((c) => c.name === "sid")!.secure).toBe(true);
  });

  test("wrong password: 401 and no cookie", async () => {
    const res = await login(await make(), "falsch");
    expect(res.statusCode).toBe(401);
    expect(res.cookies).toHaveLength(0);
  });

  test("6th attempt within 15 minutes is throttled even with the right password", async () => {
    const a = await make();
    for (let i = 0; i < 5; i++) expect((await login(a, "falsch")).statusCode).toBe(401);
    expect((await login(a, "geheim")).statusCode).toBe(429);
  });

  test("throttle window expires", () => {
    const auth = new Auth("pw");
    for (let i = 0; i < 5; i++) auth.recordAttempt("1.2.3.4", "admin", 1000);
    expect(auth.isThrottled("1.2.3.4", 1000)).toBe(true);
    expect(auth.isThrottled("5.6.7.8", 1000)).toBe(false);
    expect(auth.isThrottled("1.2.3.4", 1000 + FAILED_LOGIN_WINDOW_MS)).toBe(false);
  });

  test("API without session is 401", async () => {
    const a = await make("geheim", (x) => x.get("/api/installations", async () => []));
    expect((await a.inject("/api/installations")).statusCode).toBe(401);
    expect(
      (await a.inject({ url: "/api/installations", headers: { cookie: "sid=forged" } })).statusCode,
    ).toBe(401);
    // The router decodes the path, so an encoded one must not slip through.
    expect((await a.inject("/%61pi/installations")).statusCode).toBe(401);
  });

  test("logout ends the session", async () => {
    const a = await make("geheim", (x) => x.get("/api/installations", async () => []));
    const cookie = cookieOf(await login(a));
    const out = await a.inject({
      method: "POST",
      url: "/api/logout",
      headers: { cookie, host: "localhost:8080", ...ORIGIN },
    });
    expect(out.statusCode).toBe(204);
    expect((await a.inject({ url: "/api/installations", headers: { cookie } })).statusCode).toBe(401);
  });

  test("sessions do not survive a restart", async () => {
    const a = await make();
    const cookie = cookieOf(await login(a));
    await a.close();
    const b = await make();
    expect((await b.inject({ url: "/api/session", headers: { cookie } })).statusCode).toBe(401);
  });

  test("cross-site state change is rejected with 403", async () => {
    let deleted = false;
    const a = await make("geheim", (x) =>
      x.delete("/api/installations/:id", async () => ((deleted = true), {})),
    );
    const cookie = cookieOf(await login(a));
    const evil = await a.inject({
      method: "DELETE",
      url: "/api/installations/1",
      headers: { cookie, host: "localhost:8080", origin: "https://evil.example" },
    });
    expect(evil.statusCode).toBe(403);
    const noOrigin = await a.inject({
      method: "DELETE",
      url: "/api/installations/1",
      headers: { cookie, host: "localhost:8080" },
    });
    expect(noOrigin.statusCode).toBe(403);
    expect(deleted).toBe(false);
    const viaReferer = await a.inject({
      method: "DELETE",
      url: "/api/installations/1",
      headers: { cookie, host: "localhost:8080", referer: "http://localhost:8080/installations/1" },
    });
    expect(viaReferer.statusCode).toBe(200);
    expect(deleted).toBe(true);
  });

  test("cross-site login is rejected too", async () => {
    expect((await login(await make(), "geheim", { origin: "https://evil.example" })).statusCode).toBe(403);
  });
});
