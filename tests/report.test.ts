import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DateTime } from "luxon";
import { beforeEach, describe, expect, test } from "vitest";
import { RejectedRecipients, type Message } from "../src/alerts/channels.ts";
import type { Fault } from "../src/alerts/monitor.ts";
import { ConfigStore } from "../src/config/store.ts";
import { LiveData } from "../src/live.ts";
import { composeReport } from "../src/report/compose.ts";
import { reportPlant, type PlantFacts } from "../src/report/report.ts";
import { MonthlyReporter } from "../src/report/reporter.ts";
import { silentLogger } from "./appHelpers.ts";
import { memoryConfig, type MemoryDatabase } from "./memoryDatabase.ts";

const Z = "Europe/Berlin";
const at = (iso: string) => DateTime.fromISO(iso, { zone: Z });
const DECEMBER = at("2026-12-01");

/** One yield per day from `from` to `to`. */
const daily = (from: string, to: string, wh: number): [string, number][] => {
  const result: [string, number][] = [];
  for (let d = at(from); d <= at(to); d = d.plus({ days: 1 })) result.push([d.toISODate()!, wh]);
  return result;
};
const facts = (extra: Partial<PlantFacts> = {}): PlantFacts => ({
  name: "Dach",
  plant: undefined,
  yields: [...daily("2025-12-01", "2025-12-31", 10_000), ...daily("2026-12-01", "2026-12-31", 12_000)],
  faults: [],
  watched: true,
  ...extra,
});
const compose = (...plants: PlantFacts[]) =>
  composeReport({
    month: DECEMBER,
    plants: plants.map((p) => reportPlant(p, DECEMBER)),
    problemsSince: null,
  });

describe("content", () => {
  test("yield, change, revenue", () => {
    const message = compose(facts({ plant: { feedInTariff: 10 } }));
    expect(message.title).toBe("Solarlog Hub: Monatsbericht Dezember 2026");
    expect(message.text).toBe(
      [
        "Monatsbericht Dezember 2026",
        "",
        "Dach",
        "Ertrag: 372 kWh",
        "Dezember 2025: 310 kWh (+20 %)",
        "Erlös: 37,20 €",
        "- Keine Störungen gemeldet.",
      ].join("\n"),
    );
    expect(message.html).toContain("+20 %");
  });

  test("missing days do not distort the comparison", () => {
    const yields = [
      ...daily("2025-12-11", "2025-12-31", 10_000),
      ...daily("2026-12-01", "2026-12-20", 10_000),
      ...daily("2026-12-22", "2026-12-31", 10_000),
    ];
    const report = reportPlant(facts({ yields }), DECEMBER);
    expect(report).toMatchObject({ missingDays: 1, startsOn: null });
    expect(report.previous).toEqual({
      energy: 210_000,
      common: { now: 200_000, before: 200_000, days: 20 },
      partial: true,
    });
    const { text } = compose(facts({ yields }));
    expect(text).toContain("(0 %)");
    expect(text).toContain("An einem Tag fehlt der Ertrag.");
    expect(text).toContain("nur die Tage, für die beide Jahre Werte haben (20)");
  });

  test("a leap day is no gap", () => {
    const yields = [...daily("2027-02-01", "2027-02-28", 1000), ...daily("2028-02-01", "2028-02-29", 1000)];
    expect(reportPlant(facts({ yields }), at("2028-02-01")).previous).toMatchObject({
      common: { now: 28_000, before: 28_000 },
      partial: false,
    });
    expect(
      reportPlant(facts({ yields: yields.concat(daily("2029-02-01", "2029-02-28", 1000)) }), at("2029-02-01"))
        .previous,
    ).toMatchObject({ common: { days: 28 }, partial: false });
  });

  test("new plant, and a plant without data", () => {
    const fresh = compose(facts({ yields: daily("2026-12-13", "2026-12-31", 1000) })).text;
    expect(fresh).toContain("Erträge sind erst ab dem 13.12. gespeichert.");
    expect(fresh).toContain("Dezember 2025: keine Daten\n");
    expect(fresh).not.toContain("fehlt der Ertrag");
    const silent = compose(
      facts({ yields: daily("2026-11-01", "2026-11-30", 1), plant: { feedInTariff: 8 } }),
    );
    expect(silent.text).toContain("Ertrag: keine Daten");
    expect(silent.text).toContain("An 31 Tagen fehlt der Ertrag.");
    expect(silent.text).not.toContain("Erlös");
  });

  test("the sum compares only when every plant can", () => {
    const both = compose(
      facts(),
      facts({ name: "Scheune", plant: { feedInTariff: 10, selfConsumption: 50 } }),
    );
    expect(both.text).toContain(
      "Alle Anlagen\nErtrag: 744 kWh\nDezember 2025: 620 kWh (+20 %)\nErlös: 18,60 €",
    );
    expect(both.text).toContain("Der Erlös ist geschätzt");
    const one = compose(facts(), facts({ name: "Neu", yields: daily("2026-12-01", "2026-12-31", 1000) }));
    expect(one.text).toContain("Alle Anlagen\nErtrag: 403 kWh\nDezember 2025: 310 kWh");
    expect(one.text.split("Alle Anlagen")[1]).not.toContain("%");
  });

  test("equal problems appear once with all periods", () => {
    const fault = (since: string, endedAt: string | null, inverter = "1"): Fault => ({
      kind: "inverter",
      inverter,
      text: `WR ${inverter} liefert nichts`,
      since,
      endedAt,
    });
    const { text } = compose(
      facts({
        faults: [
          fault("2026-12-03T10:00:00Z", "2026-12-05T10:00:00Z"),
          fault("2026-12-20T10:00:00Z", "2026-12-20T12:00:00Z"),
          fault("2026-12-21T10:00:00Z", null, "2"),
        ],
      }),
    );
    expect(text).toContain(
      "- 03.12. bis 05.12., 20.12.: WR 1 liefert nichts\n- seit 21.12.: WR 2 liefert nichts",
    );
    expect(text).not.toContain("Keine Störungen");
    expect(compose(facts({ watched: false })).text).toContain(
      "Warnungen sind für diese Anlage ausgeschaltet.",
    );
  });

  test("names are escaped in HTML", () => {
    const { html } = compose(facts({ name: "<b>Müller & Co" }));
    expect(html).toContain("&lt;b&gt;Müller &amp; Co");
    expect(html).not.toContain("<b>Müller");
  });

  test("says from when on problems are known", () => {
    const text = (iso: string) => composeReport({ month: DECEMBER, plants: [], problemsSince: at(iso) }).text;
    expect(text("2026-12-29T12:00")).toContain("erst seit dem 29.12.2026 auf, frühere fehlen hier");
    expect(text("2027-01-02")).toContain("für diesen Monat also noch nicht");
  });
});

describe("delivery", () => {
  let dir: string;
  let store: ConfigStore;
  let db: MemoryDatabase;
  let now: DateTime;
  let sent: Message[];
  let failure: Error | null;
  const email = {
    enabled: false,
    monthlyReport: true,
    host: "smtp.example.org",
    from: "hub@example.org",
    to: "a@example.org",
  };

  const open = () =>
    MonthlyReporter.open(dir, {
      store,
      live: new LiveData(Z, 0, () => now),
      monitor: { faults: () => [], faultsSince: at("2026-01-01") },
      zone: Z,
      logger: silentLogger,
      now: () => now,
      send: async (channel, _settings, message) => {
        expect(channel).toBe("email");
        if (failure) throw failure;
        sent.push(message);
      },
    });

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "sl-report-"));
    now = at("2027-01-01T08:30");
    sent = [];
    failure = null;
    store = await ConfigStore.create(dir);
    const memory = memoryConfig("m");
    db = memory.db;
    await store.createDatabase(memory.config);
    const source = { type: "local", directory: "/d" };
    await store.createInstallation({ name: "Dach", source });
    await store.createInstallation({ name: "Nachbar", source, observed: true });
    await store.updateNotifications({ email });
    await db.write([
      {
        measurement: "solarlog_day",
        tags: { system: "Dach", inverter: "WR 01", group: "g" },
        time: at("2026-12-31").toUTC().toISO()!,
        fields: { Eday: { type: "float", value: 5000 }, PacMax: { type: "float", value: 0 } },
      },
    ]);
  });

  test("once per month, also after a restart, without observed plants", async () => {
    let reporter = await open();
    now = at("2027-01-01T07:59");
    await reporter.check();
    expect(sent).toHaveLength(0);
    now = at("2027-01-01T08:30");
    await reporter.check();
    await reporter.check();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("Dach\nErtrag: 5,0 kWh");
    expect(sent[0]!.text).not.toContain("Nachbar");
    reporter = await open();
    now = at("2027-01-03T12:00");
    await reporter.check();
    expect(sent).toHaveLength(1);
    now = at("2027-02-02T12:00");
    await reporter.check();
    expect(sent.map((m) => m.title.split(" ").slice(-2).join(" "))).toEqual(["Dezember 2026", "Januar 2027"]);
  });

  test("a failed delivery is repeated until the seventh", async () => {
    const reporter = await open();
    failure = new Error("kaputt");
    await reporter.check();
    expect(reporter.error).toBe("kaputt");
    failure = null;
    now = at("2027-01-08T00:30");
    await reporter.check();
    expect(sent).toHaveLength(0);
    now = at("2027-01-07T23:30");
    await reporter.check();
    expect(sent).toHaveLength(1);
    expect(reporter.error).toBeNull();
  });

  test("a rejected recipient does not lead to a second report for the others", async () => {
    const reporter = await open();
    failure = new RejectedRecipients(["a@example.org"]);
    await reporter.check();
    expect(reporter.error).toContain("a@example.org");
    failure = null;
    await reporter.check();
    expect(sent).toHaveLength(0);
  });

  test("waits for the database and hides its error text", async () => {
    const reporter = await open();
    const original = db.dailyYield.bind(db);
    db.dailyYield = () => Promise.reject(new Error("http://user:pw@influx"));
    await reporter.check();
    expect(reporter.error).toBe("Die Datenbank antwortet nicht");
    db.dailyYield = original;
    await reporter.check();
    expect(sent).toHaveLength(1);
  });

  test("off, and without own plants, nothing is sent", async () => {
    const reporter = await open();
    await store.updateNotifications({ email: { monthlyReport: false } });
    await reporter.check();
    await store.updateNotifications({ email });
    await store.deleteInstallation(store.installations[0]!.id);
    await reporter.check();
    expect(sent).toHaveLength(0);
    expect(reporter.error).toBeNull();
    await expect(reporter.sendNow(store.notifications)).rejects.toThrow("keine eigene Anlage");
  });

  test("on request at any time, without counting as the monthly one", async () => {
    writeFileSync(join(dir, "report.json"), "kaputt");
    const reporter = await open();
    now = at("2026-12-28T20:00");
    await reporter.sendNow(store.notifications);
    expect(sent[0]!.title).toContain("November 2026");
    now = at("2027-01-01T09:00");
    await reporter.check();
    expect(sent).toHaveLength(2);
  });
});
