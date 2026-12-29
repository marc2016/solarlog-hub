import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { backupKind, findBackups } from "../src/backups.ts";
import { registerBackupRoutes } from "../src/http/routes/backups.ts";
import { openImportSource } from "../src/import/importSource.ts";
import { importResult, silentLogger, startTestApp, type TestApp } from "./appHelpers.ts";
import { startFtp } from "./ftpServer.ts";

const Z = "Europe/Berlin";
const cleanup: (() => Promise<unknown>)[] = [];
/** Every byte value, so that any conversion of the text would show. */
const BYTES = Buffer.from(Array.from({ length: 512 }, (_, i) => i % 256));

let t: TestApp;
let root: string;
beforeEach(async () => {
  t = await startTestApp(
    async () => importResult(),
    (app, store) => registerBackupRoutes(app, { store, timezone: Z, logger: silentLogger, waitMs: 300 }),
  );
  cleanup.push(() => t.close());
  root = mkdtempSync(join(tmpdir(), "sl-backups-"));
  mkdirSync(join(root, "old_backup.dat"));
  for (const name of ["base_vars.js", "min260122.js", "config_1.part"]) writeFileSync(join(root, name), "x");
  writeFileSync(join(root, "backup_data_13.01.19.dat"), BYTES);
  writeFileSync(join(root, "backup_data_27.01.19.dat"), "b");
  writeFileSync(join(root, "config_1a2b3c4d5e6f7a8b.dat"), "config");
  const changed = new Date("2025-06-08T22:30:00Z"); // 9 June in Berlin
  utimesSync(join(root, "config_1a2b3c4d5e6f7a8b.dat"), changed, changed);
});
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

const create = async (source: Record<string, unknown>) =>
  (await t.store.createInstallation({ name: "Dach", enabled: false, source })).id;

async function ftpInstallation() {
  const ftp = await startFtp(root, { user: "solar", password: "pw" });
  cleanup.push(() => ftp.close());
  const source = {
    type: "ftp",
    host: "127.0.0.1",
    port: ftp.port,
    username: "solar",
    password: "pw",
    directory: "/",
  } as const;
  return { source, id: await create(source) };
}

test("names of backups", () => {
  for (const name of ["backup_data_13.01.19.dat", "solarlog_backup_190113.dat", "solarlog_backup.dat"])
    expect(backupKind(name)).toBe("data");
  for (const name of ["config_1a2b3c4d5e6f7a8b.dat", "solarlog_config.dat"])
    expect(backupKind(name)).toBe("config");
  for (const name of [
    "base_vars.js",
    "config_1.part",
    "other.dat",
    "../backup.dat",
    "a\\backup.dat",
    "backup\r\nDELE x.dat",
  ])
    expect(backupKind(name)).toBeNull();
});

test("the date comes from the name, else from the last change", () => {
  const modifiedAt = new Date("2026-05-05T12:00:00Z");
  const names = [
    "backup_1.dat",
    "backup_data_13.01.19.dat",
    "solarlog_backup_250325.dat",
    "backup_99.99.99.dat",
  ];
  const found = findBackups(
    names.map((name) => ({ name, size: 1, modifiedAt: name === "backup_1.dat" ? null : modifiedAt })),
    Z,
  );
  expect(found.map((b) => [b.name, b.date])).toEqual([
    ["backup_99.99.99.dat", "2026-05-05"],
    ["solarlog_backup_250325.dat", "2025-03-25"],
    ["backup_data_13.01.19.dat", "2019-01-13"],
    ["backup_1.dat", null],
  ]);
});

test.each(["ftp", "local"])("%s: lists the backups and returns them unchanged", async (type) => {
  const id = type === "ftp" ? (await ftpInstallation()).id : await create({ type, directory: root });
  const url = `/api/installations/${id}/backups`;
  const list = await t.api({ url });
  expect(list.statusCode).toBe(200);
  const config = ["config_1a2b3c4d5e6f7a8b.dat", "config", 6];
  const data = [
    ["backup_data_27.01.19.dat", "data", 1],
    ["backup_data_13.01.19.dat", "data", 512],
  ];
  // The FTP server of the tests does not tell times, so the configuration has no date there.
  expect(list.json().map((b: Record<string, unknown>) => [b.name, b.kind, b.size])).toEqual(
    type === "ftp" ? [...data, config] : [config, ...data],
  );
  if (type === "local") expect(list.json()[0].date).toBe("2025-06-09");

  const file = await t.api({ url: `${url}/backup_data_13.01.19.dat` });
  expect(file.statusCode).toBe(200);
  expect(file.rawPayload.equals(BYTES)).toBe(true);
  expect(file.headers["content-disposition"]).toBe("attachment; filename*=UTF-8''backup_data_13.01.19.dat");

  for (const name of ["base_vars.js", "backup_gone.dat", "..%2Fbackup.dat", "backup%0D%0ADELE%20x.dat"])
    expect((await t.api({ url: `${url}/${name}` })).statusCode).toBe(404);
});

test("not for readers, visitors, unknown installations and HTTP sources", async () => {
  const id = await create({ type: "local", directory: root });
  const headers = { host: "localhost:8080", origin: "http://localhost:8080" };
  await t.api({
    method: "POST",
    url: "/api/users",
    payload: { name: "oma", password: "geheim-genug", role: "read" },
  });
  const login = await t.app.inject({
    method: "POST",
    url: "/api/login",
    headers,
    payload: { username: "oma", password: "geheim-genug" },
  });
  expect(login.statusCode).toBe(204);
  const cookie = `sid=${login.cookies.find((c) => c.name === "sid")!.value}`;
  for (const path of ["backups", "backups/backup_data_13.01.19.dat"]) {
    const url = `/api/installations/${id}/${path}`;
    expect((await t.app.inject({ url })).statusCode).toBe(401);
    expect((await t.app.inject({ url, headers: { ...headers, cookie } })).statusCode).toBe(403);
    expect((await t.api({ url: `/api/installations/nope/${path}` })).statusCode).toBe(404);
  }
  const http = (
    await t.store.createInstallation({
      name: "H",
      enabled: false,
      source: { type: "http", url: "http://10.0.0.1/" },
    })
  ).id;
  expect((await t.api({ url: `/api/installations/${http}/backups` })).statusCode).toBe(400);
});

test("waits for a free connection only for a while", async () => {
  const { source, id } = await ftpInstallation();
  const held = await Promise.all([1, 2, 3].map(() => openImportSource(source, { logger: silentLogger })));
  const url = `/api/installations/${id}/backups`;
  const busy = await t.api({ url });
  expect(busy.statusCode).toBe(502);
  expect(busy.json().error).toContain("mit Importen beschäftigt");
  await Promise.all(held.map((s) => s.close()));
  expect((await t.api({ url })).statusCode).toBe(200);
});

test("a wrong password is reported without it", async () => {
  const { source } = await ftpInstallation();
  const id = (
    await t.store.createInstallation({ name: "X", enabled: false, source: { ...source, password: "s3cret" } })
  ).id;
  const res = await t.api({ url: `/api/installations/${id}/backups` });
  expect(res.statusCode).toBe(502);
  expect(res.json().error).toContain("Keine Verbindung zum FTP-Server");
  expect(res.payload).not.toContain("s3cret");
});
