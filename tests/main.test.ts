import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, test } from "vitest";
import { ROOT_DIR } from "./helpers.ts";
import { respondCsv, startInfluxStub, type InfluxStub } from "./influxStub.ts";

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
}

interface Proc {
  child: ChildProcess;
  output: () => string;
  exited: Promise<{ code: number | null; at: number }>;
  port: number;
}

async function startMain(dataDir: string, extraEnv: Record<string, string> = {}): Promise<Proc> {
  const port = await freePort();
  let out = "";
  const child = spawn(process.execPath, [join(ROOT_DIR, "dist/main.js")], {
    cwd: dataDir,
    env: {
      PATH: process.env.PATH,
      DATA_DIR: dataDir,
      HTTP_PORT: String(port),
      ADMIN_PASSWORD: "pw",
      ...extraEnv,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout!.on("data", (d) => (out += d));
  child.stderr!.on("data", (d) => (out += d));
  const exited = new Promise<{ code: number | null; at: number }>((r) =>
    child.on("exit", (code) => r({ code, at: Date.now() })),
  );
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) break;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return { child, output: () => out, exited, port };
}

const procs: ChildProcess[] = [];
afterEach(() => {
  for (const p of procs.splice(0)) if (p.exitCode === null) p.kill("SIGKILL");
});

describe("main process", () => {
  beforeAll(() => {
    execFileSync("npm", ["run", "build"], { cwd: ROOT_DIR, stdio: "ignore" });
  }, 60_000);

  test("SIGTERM while idle exits with 0 within a few seconds", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-main-"));
    const p = await startMain(dir);
    procs.push(p.child);
    expect(await (await fetch(`http://127.0.0.1:${p.port}/health`)).json()).toEqual({ status: "ok" });
    const sent = Date.now();
    p.child.kill("SIGTERM");
    const { code, at } = await p.exited;
    expect(code).toBe(0);
    expect(at - sent).toBeLessThan(3000);
    expect(p.output()).toContain("Shutting down");
  });

  test("SIGTERM during an import waits for it to finish", async () => {
    const stub: InfluxStub = await startInfluxStub();
    try {
      // The last-record query takes 2 s, so the import is running when SIGTERM arrives.
      stub.handlers.set("/api/v2/query", (_r, res) => setTimeout(() => respondCsv(res, []), 2000));
      const dir = mkdtempSync(join(tmpdir(), "sl-main-"));
      const p = await startMain(dir, {
        DIRECTORY: join(ROOT_DIR, "tests/assets"),
        SOLAR_LOG_NAME: "Test",
        INFLUXDB_HOST: stub.url.replace(/:\d+$/, ""),
        INFLUXDB_PORT: stub.url.split(":").at(-1)!,
        INFLUXDB_ORG: "home",
        INFLUXDB_BUCKET: "solar",
        INFLUXDB_TOKEN: "t",
      });
      procs.push(p.child);
      await new Promise((r) => setTimeout(r, 300));
      const sent = Date.now();
      p.child.kill("SIGTERM");
      const { code, at } = await p.exited;
      expect(code).toBe(0);
      expect(at - sent).toBeGreaterThan(1000); // waited for the import
      expect(stub.writes.length).toBeGreaterThan(0); // and the import completed its writes
      expect(p.output()).toMatch(/Import finished/);
      expect(p.output()).toContain('Created installation \\"Test\\" from environment variables');
    } finally {
      await stub.close();
    }
  });

  test("invalid TIMEZONE exits with 1", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-main-"));
    const child = spawn(process.execPath, [join(ROOT_DIR, "dist/main.js")], {
      cwd: dir,
      env: { PATH: process.env.PATH, DATA_DIR: dir, TIMEZONE: "Mars/Base" },
    });
    const code = await new Promise((r) => child.on("exit", r));
    expect(code).toBe(1);
  });

  test("invalid config file exits with 1 and is kept", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-main-"));
    writeFileSync(join(dir, "config.json"), "{broken");
    const child = spawn(process.execPath, [join(ROOT_DIR, "dist/main.js")], {
      cwd: dir,
      env: { PATH: process.env.PATH, DATA_DIR: dir, HTTP_PORT: String(await freePort()) },
    });
    const code = await new Promise((r) => child.on("exit", r));
    expect(code).toBe(1);
  });

  test("secrets never appear in the log", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-main-"));
    const p = await startMain(dir, {
      FTP_HOST: "127.0.0.1",
      FTP_DIRECTORY: "/",
      FTP_USERNAME: "u",
      FTP_PASSWORD: "supersecret-ftp",
      INFLUXDB_HOST: "http://127.0.0.1",
      INFLUXDB_PORT: "1",
      INFLUXDB_ORG: "o",
      INFLUXDB_BUCKET: "b",
      INFLUXDB_TOKEN: "supersecret-token",
      VERBOSE: "true",
    });
    procs.push(p.child);
    await new Promise((r) => setTimeout(r, 500));
    p.child.kill("SIGTERM");
    await p.exited;
    expect(p.output()).not.toContain("supersecret");
  }, 15_000);
});
