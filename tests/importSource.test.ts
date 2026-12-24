import { createServer, type Socket } from "node:net";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { SourceConfig } from "../src/config/schema.ts";
import { openImportSource } from "../src/import/importSource.ts";
import { runImport } from "../src/import/runImport.ts";
import { createLogger } from "../src/log.ts";
import { testSource } from "../src/source/test.ts";
import { startFtp } from "./ftpServer.ts";
import { ROOT_DIR } from "./helpers.ts";
import { memoryConfig } from "./memoryDatabase.ts";

// Two names for one server, whatever the resolver of the test machine says.
vi.mock("node:dns/promises", () => ({
  lookup: async (host: string) => {
    if (host === "127.0.0.1" || host === "localhost") return [{ address: "127.0.0.1", family: 4 }];
    throw new Error(`ENOTFOUND ${host}`);
  },
}));

const FULL = "530 Sorry, the maximum number of connections (10) for your host are already connected.";

const log: string[] = [];
const logger = createLogger(false, { write: (s: string) => (log.push(s), true) } as never);

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
  log.length = 0;
});

const ftpConfig = (port: number): SourceConfig => ({
  type: "ftp",
  host: "127.0.0.1",
  port,
  username: "solar",
  password: "pw",
  directory: "/tests/assets",
});

/** Answers logins only; `greet` and `login` return the reply to the nth connection. */
async function startFakeFtp(replies: { greet?: (n: number) => string; login?: (n: number) => string }) {
  const stats = { connections: 0, open: 0, commands: [] as string[] };
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    const n = ++stats.connections;
    stats.open++;
    sockets.add(socket);
    socket.on("error", () => undefined);
    socket.on("close", () => {
      stats.open--;
      sockets.delete(socket);
    });
    const greeting = replies.greet?.(n) ?? "220 ready";
    socket.write(`${greeting}\r\n`);
    if (!greeting.startsWith("220")) return void socket.end();
    socket.on("data", (data) => {
      for (const line of data.toString().split("\r\n").filter(Boolean)) {
        const command = line.split(" ")[0]!;
        stats.commands.push(command);
        const reply =
          command === "USER"
            ? "331 password"
            : command === "PASS"
              ? (replies.login?.(n) ?? "230 ok")
              : command === "QUIT"
                ? "221 bye"
                : "200 ok";
        socket.write(`${reply}\r\n`);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanup.push(async () => {
    for (const s of sockets) s.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  return { stats, port: (server.address() as { port: number }).port };
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 100));

describe("connections per FTP server", () => {
  test("11 installations on one server never hold more than 3 connections", async () => {
    let open = 0;
    let most = 0;
    const ftp = await startFtp(ROOT_DIR, {
      user: "solar",
      password: "pw",
      onConnections: (change) => {
        open += change;
        most = Math.max(most, open);
      },
    });
    cleanup.push(() => ftp.close());
    const results = await Promise.all(
      Array.from({ length: 11 }, (_, i) =>
        runImport(
          {
            id: `${i}`,
            name: `Anlage ${i}`,
            enabled: true,
            intervalSeconds: 600,
            source: ftpConfig(ftp.port),
          } as never,
          [memoryConfig(`limit-${i}`).config],
          { zone: "Europe/Berlin", logger },
        ),
      ),
    );
    expect(results.every((r) => r.filesRead > 0 && r.databases[0]!.error === null)).toBe(true);
    expect(most).toBe(3);
  });

  test("another server and the connection test do not wait", async () => {
    const busy = await startFakeFtp({});
    const other = await startFakeFtp({});
    const held = await Promise.all([1, 2, 3].map(() => openImportSource(ftpConfig(busy.port), { logger })));
    const waiting = openImportSource(ftpConfig(busy.port), { logger });
    await (await openImportSource(ftpConfig(other.port), { logger })).close();
    expect(busy.stats.connections).toBe(3);
    await testSource(ftpConfig(busy.port), 200);
    expect(busy.stats.connections).toBe(4);
    await held[0]!.close();
    await (await waiting).close();
    await Promise.all(held.map((s) => s.close()));
    expect(busy.stats.connections).toBe(5);
  });

  test("different users and different names of one server share the limit", async () => {
    const ftp = await startFakeFtp({});
    const config = (i: number) =>
      ({
        ...ftpConfig(ftp.port),
        username: `user${i}`,
        host: i % 2 ? "localhost" : "127.0.0.1",
      }) as SourceConfig;
    const held = await Promise.all([1, 2, 3].map((i) => openImportSource(config(i), { logger })));
    const waiting = openImportSource(config(4), { logger });
    await pause();
    expect(ftp.stats.connections).toBe(3);
    await held[0]!.close();
    await (await waiting).close();
    await Promise.all(held.map((s) => s.close()));
  });

  test("shutdown ends the waiting and frees the place in the queue", async () => {
    const ftp = await startFakeFtp({});
    const held = await Promise.all([1, 2, 3].map(() => openImportSource(ftpConfig(ftp.port), { logger })));
    const ac = new AbortController();
    const waiting = openImportSource(ftpConfig(ftp.port), { logger, signal: ac.signal });
    const next = openImportSource(ftpConfig(ftp.port), { logger });
    ac.abort();
    await expect(waiting).rejects.toThrow(/shutting down/);
    await held[0]!.close();
    await (await next).close();
    await Promise.all(held.map((s) => s.close()));
  });

  test("logs out before disconnecting", async () => {
    const ftp = await startFakeFtp({});
    await (await openImportSource(ftpConfig(ftp.port), { logger })).close();
    await pause();
    expect(ftp.stats.commands.at(-1)).toBe("QUIT");
    expect(ftp.stats.open).toBe(0);
  });
});

describe("FTP server is full", () => {
  const waits: number[] = [];
  const sleep = async (ms: number) => void waits.push(ms);
  afterEach(() => void (waits.length = 0));

  test.each([
    ["at login", { login: (n: number) => (n === 1 ? FULL : "230 ok") }],
    [
      "at the greeting",
      { greet: (n: number) => (n === 1 ? "421 Too many connections (8) from this IP" : "220 ready") },
    ],
  ])("refused %s: tried again after 60 s", async (_, replies) => {
    const ftp = await startFakeFtp(replies);
    await (await openImportSource(ftpConfig(ftp.port), { logger, sleep })).close();
    expect(waits).toEqual([60_000]);
    expect(log.join("")).toContain("too many connections (attempt 1)");
  });

  test("gives up after 5 tries with the server's message and frees its slot", async () => {
    const ftp = await startFakeFtp({ login: () => FULL });
    for (let i = 0; i < 4; i++)
      await expect(openImportSource(ftpConfig(ftp.port), { logger, sleep })).rejects.toThrow(FULL);
    expect(ftp.stats.connections).toBe(20);
    expect(waits).toHaveLength(16);
  });

  test.each(["530 Login incorrect.", "530 Too many failed login attempts."])(
    "%s fails at once",
    async (reply) => {
      const ftp = await startFakeFtp({ login: () => reply });
      await expect(openImportSource(ftpConfig(ftp.port), { logger, sleep })).rejects.toThrow(reply);
      expect(ftp.stats.connections).toBe(1);
      expect(waits).toEqual([]);
    },
  );
});
