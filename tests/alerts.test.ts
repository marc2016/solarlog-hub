import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, type Server } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DateTime } from "luxon";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createSend, type Channel, type Message } from "../src/alerts/channels.ts";
import { AlertMonitor } from "../src/alerts/monitor.ts";
import { judgeData, judgeInverters, judgePeers, judgeYield } from "../src/alerts/rules.ts";
import type { Comparison } from "../src/comparison.ts";
import { alertSettings } from "../src/config/alerts.ts";
import {
  buildInstallation,
  CONFIG_VERSION,
  parseNotifications,
  ValidationError,
} from "../src/config/schema.ts";
import { ConfigStore } from "../src/config/store.ts";
import { registerAlertRoutes } from "../src/http/routes/alerts.ts";
import type { ImportStatus } from "../src/import/scheduler.ts";
import { LiveData } from "../src/live.ts";
import { ReferenceData } from "../src/reference.ts";
import { importResult, silentLogger, startTestApp, type TestApp } from "./appHelpers.ts";
import { memoryConfig, type MemoryDatabase } from "./memoryDatabase.ts";

const Z = "Europe/Berlin";
const TOKEN = "a".repeat(30);
const USER_KEY = "u".repeat(30);
const source = { type: "local", directory: "/d" };
const email = {
  enabled: true,
  host: "smtp.example.org",
  username: "me",
  password: "supersecret",
  from: "hub@example.org",
  to: "a@example.org, b@example.org",
};
const pushover = { enabled: true, token: TOKEN, userKey: USER_KEY };
const tempDir = () => mkdtempSync(join(tmpdir(), "sl-alerts-"));

const fieldsOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    return Object.keys((err as ValidationError).fields).sort();
  }
  return [];
};

describe("settings", () => {
  test("e-mail with defaults and several recipients", () => {
    expect(parseNotifications({ email }).email).toMatchObject({
      port: 587,
      security: "starttls",
      to: ["a@example.org", "b@example.org"],
    });
    expect(parseNotifications({ email: { ...email, security: "tls" } }).email!.port).toBe(465);
  });

  test("an enabled channel must be complete, a disabled one not", () => {
    expect(fieldsOf(() => parseNotifications({ email: {}, pushover: {} }))).toEqual([
      "email.from",
      "email.host",
      "email.to",
      "pushover.token",
      "pushover.userKey",
    ]);
    expect(
      fieldsOf(() => parseNotifications({ email: { enabled: false }, pushover: { enabled: false } })),
    ).toEqual([]);
  });

  test("the monthly report is off by default and needs complete settings without warnings", () => {
    expect(parseNotifications({ email }).email!.monthlyReport).toBe(false);
    const only = { enabled: false, monthlyReport: true };
    expect(fieldsOf(() => parseNotifications({ email: only }))).toEqual([
      "email.from",
      "email.host",
      "email.to",
    ]);
    expect(parseNotifications({ email: { ...email, ...only } }).email).toMatchObject(only);
  });

  test.each([
    ["to", "a@example.org\r\nBcc: x@example.org"],
    ["to", "nobody"],
    ["from", "a b@example.org"],
    ["host", "smtp://example.org"],
    ["port", 0],
    ["security", "ssl"],
  ])("rejects %s = %j", (key, value) => {
    expect(fieldsOf(() => parseNotifications({ email: { ...email, [key]: value } }))).toEqual([
      `email.${key}`,
    ]);
  });

  test("left-out secrets are kept, empty ones cleared, null removes a channel", () => {
    const stored = parseNotifications({ email, pushover });
    const { password: _, ...rest } = email;
    expect(parseNotifications({ email: rest }, stored)).toEqual(stored);
    expect(parseNotifications({ email: { ...rest, password: "" } }, stored).email!.password).toBe("");
    expect(parseNotifications({ email: null }, stored)).toEqual({ pushover: stored.pushover });
  });

  test("own plants warn by default, observed ones do not", () => {
    const build = (extra: object) =>
      buildInstallation({ name: "Dach", source, ...extra }, undefined, [], "1");
    expect(build({}).alerts).toBeUndefined();
    expect(build({ alerts: { enabled: null, threshold: "" } }).alerts).toBeUndefined();
    expect(alertSettings(build({}))).toEqual({ enabled: true, threshold: 60 });
    expect(alertSettings(build({ observed: true })).enabled).toBe(false);
    expect(alertSettings(build({ observed: true, alerts: { enabled: true, threshold: "40" } }))).toEqual({
      enabled: true,
      threshold: 40,
    });
    expect(fieldsOf(() => build({ alerts: { threshold: 5 } }))).toEqual(["alerts.threshold"]);
  });

  test("a config of version 5 is upgraded without recipients", async () => {
    const dir = tempDir();
    const installation = { id: "1", name: "Dach", enabled: true, intervalSeconds: 600, source };
    writeFileSync(
      join(dir, "config.json"),
      JSON.stringify({ version: 5, databases: [], installations: [installation] }),
    );
    const store = await ConfigStore.load(dir);
    expect(store.installations).toEqual([installation]);
    expect(store.notifications).toEqual({});
    expect(existsSync(join(dir, "config.v5.json"))).toBe(true);
    await store.updateNotifications({ email, pushover });
    const again = await ConfigStore.load(dir);
    expect(again.notifications).toEqual(store.notifications);
    expect(JSON.parse(readFileSync(join(dir, "config.json"), "utf8")).version).toBe(CONFIG_VERSION);
  });
});

describe("rules", () => {
  const comparison = (
    own: (number | null)[],
    expected: (number | null)[],
    others: number[][] = [],
  ): Comparison => ({
    days: own.map((_, i) => `2024-06-${10 + i}`),
    plants: [own, ...others].map((values, i) => ({ id: String(i), name: `P${i}`, observed: false, values })),
    expected,
    share: null,
    normal: null,
    errors: [],
  });
  const LATER = "2024-07-01";

  test("three bad days in a row", () => {
    const verdict = judgeYield(comparison([5, 2, 2, 2], [5, 5, 5, 5]), LATER, 60);
    expect(verdict.state).toBe("problem");
    expect(verdict).toHaveProperty("text", expect.stringContaining("nur 40 % des erwarteten Ertrags"));
    expect(judgeYield(comparison([5, 2, 2, 2], [5, 5, 5, 5]), LATER, 40).state).toBe("ok");
  });
  test.each([
    ["two bad days", [5, 5, 2, 2], [5, 5, 5, 5], "unknown"],
    ["a good day ends it", [2, 2, 2, 4], [5, 5, 5, 5], "ok"],
    ["dark and missing days are skipped", [2, 2, 0, null, 2], [5, 5, 0.4, 5, 5], "problem"],
    ["no reference", [2, 2, 2], [null, null, null], "unknown"],
    ["no yield at all", [0, 0, 0], [5, 5, 5], "problem"],
  ])("%s", (_, own, expected, state) => {
    expect(judgeYield(comparison(own, expected), LATER, 60).state).toBe(state);
  });
  test("the last day with data is not judged", () => {
    expect(judgeYield(comparison([5, 2, 2, 2], [5, 5, 5, 5]), "2024-06-13", 60).state).toBe("unknown");
  });
  test("old days do not count", () => {
    const own = [2, 2, 2, ...Array<null>(14).fill(null)];
    expect(
      judgeYield(
        comparison(
          own,
          own.map(() => 5),
        ),
        LATER,
        60,
      ).state,
    ).toBe("unknown");
  });
  test("other plants: the mean of at least two", () => {
    const own = [2, 2, 2];
    expect(
      judgePeers(
        comparison(
          own,
          [],
          [
            [4, 4, 4],
            [6, 6, 6],
          ],
        ),
        LATER,
        60,
      ).state,
    ).toBe("problem");
    expect(judgePeers(comparison(own, [], [[4, 4, 4]]), LATER, 60).state).toBe("unknown");
  });

  /** 10-minute values that end at noon; watts per inverter as a function of the minutes before. */
  const curve = (watts: ((before: number) => number)[], steps = 12) => ({
    date: "2024-06-21",
    series: watts.map((w, i) => ({
      inverter: `WR ${i + 1}`,
      group: "g",
      points: Array.from({ length: steps }, (_, k): [string, number] => {
        const before = (steps - 1 - k) * 10;
        return [new Date(Date.UTC(2024, 5, 21, 10) - before * 60_000).toISOString(), w(before)];
      }),
    })),
  });
  const yields = (...wh: number[]) => ({
    days: 31,
    total: [],
    series: wh.map((v, i) => ({
      inverter: `WR ${i + 1}`,
      group: "g",
      points: [["2024-06-01", v]] as [string, number][],
    })),
  });
  const WR1 = JSON.stringify(["g", "WR 1"]);
  const states = (...args: Parameters<typeof judgeInverters>) =>
    [...judgeInverters(...args).values()].map((v) => v.state);

  test.each([
    ["one fails", [() => 0, () => 3000], 12, ["problem", "ok"]],
    ["failed an hour ago", [(b: number) => (b < 60 ? 0 : 3000), () => 3000], 12, ["ok", "ok"]],
    ["night", [() => 0, () => 0], 12, ["unknown", "unknown"]],
    ["dawn on the other roof", [() => 0, (b: number) => 1100 - b * 10], 12, ["unknown", "ok"]],
    ["not enough data yet", [() => 0, () => 3000], 6, ["unknown", "ok"]],
    ["a single inverter", [() => 0], 12, ["unknown"]],
  ])("inverters: %s", (_, watts, steps, expected) => {
    expect(states(curve(watts, steps), yields(...watts.map(() => 9)), new Set())).toEqual(expected);
  });
  test("inverters without yield are ignored unless a warning is active", () => {
    const power = curve([() => 0, () => 3000]);
    expect([...judgeInverters(power, yields(0, 9), new Set()).keys()]).not.toContain(WR1);
    expect(judgeInverters(power, yields(0, 9), new Set([WR1])).get(WR1)!.state).toBe("problem");
  });

  const now = DateTime.fromISO("2024-06-21T12:00:00", { zone: Z });
  const facts = {
    now,
    zone: Z,
    intervalSeconds: 600,
    imported: true,
    everSucceeded: true,
    successSince: now.minus({ minutes: 5 }),
    lastRecord: now.minus({ minutes: 10 }),
  };
  test.each([
    ["fresh", {}, "ok"],
    ["winter night", { lastRecord: now.minus({ hours: 17 }) }, "ok"],
    ["old record", { lastRecord: now.minus({ hours: 25 }) }, "problem"],
    ["read once a day", { lastRecord: now.minus({ hours: 38 }), intervalSeconds: 86_400 }, "ok"],
    ["imports fail", { successSince: now.minus({ hours: 25 }), lastRecord: undefined }, "problem"],
    ["just started", { imported: false, lastRecord: now.minus({ days: 3 }) }, "unknown"],
    ["first import still fails", { everSucceeded: false, lastRecord: null }, "unknown"],
    ["database down", { lastRecord: undefined }, "unknown"],
  ])("data: %s", (_, change, state) => {
    expect(judgeData({ ...facts, ...change }).state).toBe(state);
  });
});

describe("monitor", () => {
  let dir: string;
  let store: ConfigStore;
  let db: MemoryDatabase;
  let now: DateTime;
  let status: Partial<ImportStatus>;
  let sent: { channel: Channel; message: Message }[];
  let failing: Set<Channel>;
  let id: string;

  const open = () =>
    AlertMonitor.open(dir, {
      store,
      live: new LiveData(Z, 0, () => now),
      reference: new ReferenceData(Z, { openMeteo: "http://127.0.0.1:1", pvgis: "http://127.0.0.1:1" }),
      status: () => status as ImportStatus,
      zone: Z,
      logger: silentLogger,
      now: () => now,
      send: async (channel, _settings, message) => {
        if (failing.has(channel)) throw new Error(`${channel} kaputt`);
        sent.push({ channel, message });
      },
    });
  /** Two hours of data up to now, one value per inverter in W. */
  const produce = async (...watts: number[]) => {
    const point = (
      measurement: string,
      inverter: number,
      time: DateTime,
      fields: Record<string, number>,
    ) => ({
      measurement,
      tags: { system: "Dach", inverter: `WR ${inverter + 1}`, group: "g" },
      time: time.toUTC().toISO()!,
      fields: Object.fromEntries(
        Object.entries(fields).map(([k, value]) => [k, { type: "int" as const, value }]),
      ),
    });
    await db.write(
      watts.flatMap((w, i) => [
        point("solarlog_day", i, now.minus({ days: 2 }).startOf("day"), { Eday: 9000, PacMax: 0 }),
        ...Array.from({ length: 12 }, (_, k) =>
          point("solarlog_min", i, now.minus({ minutes: k * 10 }), { Pac: w, Eday: 0, temperature: 0 }),
        ),
      ]),
    );
    const at = now.toUTC().toISO()!;
    status = { lastSuccessAt: at, lastRun: { result: "success" } as ImportStatus["lastRun"] };
  };

  beforeEach(async () => {
    dir = tempDir();
    now = DateTime.fromISO("2024-06-21T12:00:00", { zone: Z });
    sent = [];
    failing = new Set();
    store = await ConfigStore.create(dir);
    const memory = memoryConfig("m");
    db = memory.db;
    await store.createDatabase(memory.config);
    id = (await store.createInstallation({ name: "Dach", source })).id;
    await store.updateNotifications({ email, pushover });
  });

  test("one message at the start and one at the end, also across a restart", async () => {
    let monitor = await open();
    await produce(0, 3000);
    await monitor.check();
    expect(sent.map((s) => s.channel)).toEqual(["email", "pushover"]);
    expect(sent[0]!.message).toEqual({
      title: "Solarlog Hub: Warnung für Dach",
      text: "Dach: Wechselrichter WR 1 liefert nichts, während die anderen Strom erzeugen.",
    });
    expect(monitor.active).toMatchObject([{ installationId: id, installation: "Dach", kind: "inverter" }]);

    monitor = await open();
    now = now.plus({ hours: 1 });
    await produce(0, 3000);
    await monitor.check();
    now = now.plus({ hours: 11 }); // night: nothing to judge
    await monitor.check();
    expect(sent).toHaveLength(2);

    now = now.plus({ hours: 13 });
    await produce(2000, 3000);
    await monitor.check();
    await monitor.check();
    expect(sent).toHaveLength(4);
    expect(sent[2]!.message.title).toBe("Solarlog Hub: Entwarnung für Dach");
    expect(sent[2]!.message.text).toContain("Der Wechselrichter liefert wieder. (WR 1)");
    expect(monitor.active).toEqual([]);
  });

  test("ended warnings are kept for the monthly report", async () => {
    const began = now;
    let monitor = await open();
    await produce(0, 3000);
    await monitor.check();
    now = now.plus({ days: 1 });
    await produce(2000, 3000);
    await monitor.check();
    now = now.plus({ days: 1 });
    await produce(0, 3000);
    await monitor.check();

    monitor = await open();
    const start = began.startOf("month");
    const faults = () => monitor.faults(id, start, start.plus({ months: 1 }));
    expect(monitor.faultsSince.toMillis()).toBe(began.toMillis());
    expect(faults().map((f) => [f.kind, f.endedAt === null])).toEqual([
      ["inverter", false],
      ["inverter", true],
    ]);
    expect(monitor.faults(id, start.minus({ months: 1 }), start)).toEqual([]);
    expect(monitor.faults(id, began.plus({ days: 4 }), began.plus({ days: 5 }))).toHaveLength(1);

    // Switched off warnings end, but stay known.
    await store.updateInstallation(id, { alerts: { enabled: false } });
    await monitor.check();
    expect(faults().map((f) => f.endedAt === null)).toEqual([false, false]);
    now = now.plus({ days: 101 });
    await monitor.check();
    expect(faults()).toEqual([]);
  });

  test("a state file from before the history is read", async () => {
    const entry = { installationId: id, kind: "data", text: "Keine Daten", since: "2024-06-01T00:00:00Z" };
    writeFileSync(
      join(dir, "alerts.json"),
      JSON.stringify({ version: 1, alerts: [{ ...entry, sent: ["email"] }], watched: {} }),
    );
    const monitor = await open();
    expect(monitor.active).toHaveLength(1);
    expect(monitor.faultsSince.toMillis()).toBe(now.toMillis());
  });

  test("a failed delivery is repeated on that channel only", async () => {
    const monitor = await open();
    failing.add("email");
    await produce(0, 3000);
    await monitor.check();
    expect(monitor.deliveryErrors).toEqual({ email: "email kaputt" });
    failing.clear();
    await monitor.check();
    expect(sent.map((s) => s.channel)).toEqual(["pushover", "email"]);
    expect(monitor.deliveryErrors).toEqual({});
  });

  test("an end is not announced where the start never arrived", async () => {
    const monitor = await open();
    failing.add("email");
    await produce(0, 3000);
    await monitor.check();
    failing.clear();
    now = now.plus({ hours: 3 });
    await produce(2000, 3000);
    await monitor.check();
    expect(sent.map((s) => s.channel)).toEqual(["pushover", "pushover"]);
  });

  test("without recipients warnings are listed; recipients added later hear of them once", async () => {
    await store.updateNotifications({ email: null, pushover: null });
    const monitor = await open();
    await produce(0, 3000);
    await monitor.check();
    expect(monitor.active).toHaveLength(1);
    expect(sent).toEqual([]);
    await store.updateNotifications({ pushover });
    await monitor.check();
    await monitor.check();
    expect(sent.map((s) => s.channel)).toEqual(["pushover"]);
  });

  test("switching warnings off or deleting the plant ends them silently", async () => {
    const monitor = await open();
    await produce(0, 3000);
    await monitor.check();
    await store.updateInstallation(id, { alerts: { enabled: false } });
    await monitor.check();
    expect(monitor.active).toEqual([]);
    await store.updateInstallation(id, { alerts: null });
    await monitor.check();
    expect(monitor.active).toHaveLength(1);
    await store.deleteInstallation(id);
    expect(monitor.active).toEqual([]);
    await monitor.check();
    expect(sent.filter((s) => s.message.title.includes("Entwarnung"))).toEqual([]);
  });

  test("failing imports, and data again", async () => {
    await store.updateNotifications({ email: null });
    const monitor = await open();
    await produce(1000, 1000);
    await monitor.check();
    status.lastRun = { result: "error" } as ImportStatus["lastRun"];
    now = now.plus({ hours: 23 });
    await monitor.check();
    expect(sent).toEqual([]);
    now = now.plus({ hours: 2 });
    await monitor.check();
    expect(sent[0]!.message.text).toContain("Der letzte erfolgreiche Import war am 21.06.2024, 12:00 Uhr.");
    await produce(1000, 1000);
    await monitor.check();
    expect(sent[1]!.message.text).toContain("Es kommen wieder neue Daten an.");
    expect(sent).toHaveLength(2);
  });

  test("yields against two other plants", async () => {
    const day = (system: string, daysAgo: number, value: number) => ({
      measurement: "solarlog_day",
      tags: { system, inverter: "WR 1", group: "g" },
      time: now.startOf("day").minus({ days: daysAgo }).toUTC().toISO()!,
      fields: { Eday: { type: "int" as const, value }, PacMax: { type: "int" as const, value: 0 } },
    });
    await store.updateNotifications({ email: null });
    const plant = { peakPower: 10 };
    await store.updateInstallation(id, { plant });
    for (const name of ["Scheune", "Nachbar"])
      await store.createInstallation({ name, source, plant, alerts: { enabled: false } });
    await produce(1000);
    for (const n of [1, 2, 3])
      await db.write([day("Dach", n, 20_000), day("Scheune", n, 50_000), day("Nachbar", n, 50_000)]);
    const monitor = await open();
    await monitor.check();
    expect(monitor.active.map((a) => a.kind)).toEqual(["peers"]);
    expect(sent[0]!.message.text).toContain("nur 40 % von deren Mittel (Schwelle 60 %)");
    await store.updateInstallation(id, { alerts: { threshold: 30 } });
    await monitor.check();
    expect(sent[1]!.message.text).toContain("Entwarnung");
  });

  test("a broken state file does not keep the hub from starting", async () => {
    writeFileSync(join(dir, "alerts.json"), "{broken");
    const monitor = await open();
    expect(monitor.active).toEqual([]);
    await monitor.check();
    expect(JSON.parse(readFileSync(join(dir, "alerts.json"), "utf8")).version).toBe(1);
  });
});

describe("channels", () => {
  const message = { title: "Solarlog Hub: Warnung für Süddach", text: "Grüße" };
  const closers: (() => void)[] = [];
  afterEach(() => closers.splice(0).forEach((close) => close()));

  /** A mail server that speaks just enough SMTP. */
  async function smtp(options: { rejectLogin?: boolean; reject?: string } = {}) {
    const commands: string[] = [];
    const server = createServer((socket) => {
      let data = false;
      let buffer = "";
      const reply = (line: string) => socket.write(`${line}\r\n`);
      socket.on("error", () => undefined);
      reply("220 test");
      socket.on("data", (chunk) => {
        buffer += chunk.toString();
        for (let end = buffer.indexOf("\r\n"); end >= 0; end = buffer.indexOf("\r\n")) {
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          commands.push(line);
          if (data) {
            if (line === ".") {
              data = false;
              reply("250 ok");
            }
          } else if (line.startsWith("EHLO")) socket.write("250-test\r\n250 AUTH PLAIN\r\n");
          else if (line === "STARTTLS") reply("502 not supported");
          else if (line.startsWith("AUTH"))
            reply(options.rejectLogin ? `535 bad login ${line.split(" ")[2]} supersecret` : "235 ok");
          else if (line === "DATA") {
            data = true;
            reply("354 go");
          } else if (options.reject && line.includes(options.reject)) reply("550 unknown");
          else reply(line === "QUIT" ? "221 bye" : "250 ok");
        }
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    closers.push(() => server.close());
    const port = (server.address() as AddressInfo).port;
    const settings = (extra: object = {}) =>
      parseNotifications({ email: { ...email, host: "127.0.0.1", port, security: "none", ...extra } });
    return { commands, settings };
  }

  test("e-mail to all recipients", async () => {
    const { commands, settings } = await smtp();
    await createSend()("email", settings(), message);
    expect(commands.filter((c) => c.startsWith("RCPT"))).toEqual([
      "RCPT TO:<a@example.org>",
      "RCPT TO:<b@example.org>",
    ]);
    expect(commands.find((c) => c.startsWith("Subject:"))).toContain("=?UTF-8?");
  });

  test("errors never show the password", async () => {
    const { settings } = await smtp({ rejectLogin: true });
    const error = await createSend()("email", settings(), message).catch((e: Error) => e);
    expect((error as Error).message).toContain("bad login");
    expect((error as Error).message).not.toContain("supersecret");
    const login = Buffer.from("\0me\0supersecret").toString("base64");
    expect((error as Error).message).not.toContain(login);
  });

  test("STARTTLS is not silently given up", async () => {
    const { commands, settings } = await smtp();
    await expect(createSend()("email", settings({ security: "starttls" }), message)).rejects.toThrow();
    expect(commands.some((c) => c.startsWith("AUTH") || c.startsWith("MAIL"))).toBe(false);
  });

  test("a rejected recipient is named", async () => {
    const { settings } = await smtp({ reject: "<b@" });
    await expect(createSend()("email", settings(), message)).rejects.toThrow("abgelehnt: b@example.org");
  });

  async function pushoverStub(status: number, body: object) {
    const requests: URLSearchParams[] = [];
    const server: Server = createHttpServer((req, res) => {
      let text = "";
      req.on("data", (d) => (text += d));
      req.on("end", () => {
        requests.push(new URLSearchParams(text));
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    closers.push(() => server.close());
    return { requests, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` };
  }

  test("Pushover gets token, user, title and a text within its limit", async () => {
    const { requests, url } = await pushoverStub(200, { status: 1 });
    const settings = parseNotifications({ pushover });
    await createSend(url)("pushover", settings, { ...message, text: "x".repeat(2000) });
    const sent = Object.fromEntries(requests[0]!);
    expect(sent).toMatchObject({ token: TOKEN, user: USER_KEY, title: message.title });
    expect(sent.message).toHaveLength(1024);
  });

  test("Pushover explains a wrong token", async () => {
    const { url } = await pushoverStub(400, { status: 0, errors: [`application token ${TOKEN} is invalid`] });
    await expect(createSend(url)("pushover", parseNotifications({ pushover }), message)).rejects.toThrow(
      "Pushover meldet: application token *** is invalid",
    );
  });
});

describe("API", () => {
  let t: TestApp;
  let sent: { channel: Channel; password?: string }[];
  beforeEach(async () => {
    sent = [];
    t = await startTestApp(async () => importResult());
    await t.close();
    const monitor = await AlertMonitor.open(tempDir(), {
      store: t.store,
      live: new LiveData(Z),
      reference: new ReferenceData(Z),
      status: () => undefined,
      zone: Z,
      logger: silentLogger,
    });
    t = await startTestApp(
      async () => importResult(),
      (app, store) =>
        registerAlertRoutes(app, {
          store,
          monitor,
          reporter: {
            error: "Die Datenbank antwortet nicht",
            sendNow: async (settings) => {
              sent.push({ channel: "email", password: settings.email?.password });
              if (settings.email?.host === "kaputt") throw new Error("nein");
            },
          },
          send: async (channel, settings) => {
            sent.push({ channel, password: settings.email?.password });
            if (channel === "pushover") throw new Error("Pushover meldet: nein");
          },
        }),
    );
  });
  afterEach(() => t.close());

  test("secrets are write-only", async () => {
    const put = await t.api({ method: "PUT", url: "/api/notifications", payload: { email, pushover } });
    const get = await t.api({ url: "/api/notifications" });
    expect(put.json()).toEqual(get.json());
    expect(get.json()).toMatchObject({
      email: { host: "smtp.example.org", passwordSet: true },
      pushover: { enabled: true, tokenSet: true, userKeySet: true },
    });
    for (const secret of ["supersecret", TOKEN, USER_KEY]) expect(get.body).not.toContain(secret);
  });

  test("invalid settings name the field and are not stored", async () => {
    const res = await t.api({
      method: "PUT",
      url: "/api/notifications",
      payload: { pushover: { token: "x" } },
    });
    expect(res.statusCode).toBe(400);
    expect(Object.keys(res.json().fields)).toEqual(["pushover.token", "pushover.userKey"]);
    expect(t.store.notifications).toEqual({});
  });

  test("test message with the stored password, without storing", async () => {
    await t.store.updateNotifications({ email });
    const run = (payload: object) => t.api({ method: "POST", url: "/api/notifications/test", payload });
    const { password: _, ...settings } = email;
    const ok = await run({ channel: "email", settings: { ...settings, host: "other" } });
    expect(ok.json()).toEqual({ ok: true, message: "Testnachricht verschickt" });
    expect(sent).toEqual([{ channel: "email", password: "supersecret" }]);
    expect(t.store.notifications.email!.host).toBe("smtp.example.org");
    expect((await run({ channel: "pushover", settings: pushover })).json()).toEqual({
      ok: false,
      error: "Pushover meldet: nein",
    });
    expect((await run({ channel: "fax" })).statusCode).toBe(400);
  });

  test("last monthly report with the stored password, without storing", async () => {
    await t.store.updateNotifications({ email });
    const run = (settings: object) =>
      t.api({ method: "POST", url: "/api/notifications/report", payload: { settings } });
    expect((await run({ enabled: false })).json()).toEqual({ ok: true, message: "Bericht verschickt" });
    expect(sent).toEqual([{ channel: "email", password: "supersecret" }]);
    expect(t.store.notifications.email).toMatchObject({ enabled: true, monthlyReport: false });
    expect((await run({ host: "kaputt" })).json()).toEqual({ ok: false, error: "nein" });
    expect((await run({ to: "" })).statusCode).toBe(400);
  });

  test("current warnings", async () => {
    expect((await t.api({ url: "/api/alerts" })).json()).toEqual({
      alerts: [],
      deliveryErrors: {},
      reportError: "Die Datenbank antwortet nicht",
    });
    expect((await t.app.inject({ url: "/api/notifications" })).statusCode).toBe(401);
  });
});
