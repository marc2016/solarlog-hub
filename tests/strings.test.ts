import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DateTime } from "luxon";
import { beforeEach, describe, expect, test } from "vitest";
import { AlertMonitor } from "../src/alerts/monitor.ts";
import { judgeStrings } from "../src/alerts/strings.ts";
import { ConfigStore } from "../src/config/store.ts";
import type { ImportStatus } from "../src/import/scheduler.ts";
import { LiveData, type StringDays } from "../src/live.ts";
import type { PointData } from "../src/model.ts";
import { ReferenceData } from "../src/reference.ts";
import { silentLogger } from "./appHelpers.ts";
import { memoryConfig, type MemoryDatabase } from "./memoryDatabase.ts";

const Z = "Europe/Berlin";
const LATER = "2024-07-01";

/** `name` is "inverter/string", the values are W per day. */
const days = (strings: Record<string, number[]>): StringDays[] =>
  Object.entries(strings).map(([name, watts]) => {
    const [inverter, string] = name.split("/") as [string, string];
    return {
      inverter,
      group: "g",
      string,
      points: watts.map((w, i): [string, number] => [`2024-06-${String(10 + i)}`, w]),
    };
  });
const steady = (watts: number, n = 10) => Array<number>(n).fill(watts);
const states = (recent: Record<string, number[]>, reference: Record<string, number[]>) =>
  [...judgeStrings(days(recent), days(reference), LATER, 60).values()].map((v) => v.state);

describe("rule", () => {
  const usual = { "A/1": steady(1000), "A/2": steady(500), "B/1": steady(1000) };

  test("names string, inverter, share and threshold", () => {
    const recent = { "A/1": [900, 900, 900, 900], "A/2": [450, 180, 180, 180], "B/1": [900, 900, 900, 900] };
    const [a1, a2, b1] = [...judgeStrings(days(recent), days(usual), LATER, 60).values()];
    expect([a1!.state, b1!.state]).toEqual(["ok", "ok"]);
    expect(a2).toEqual({
      state: "problem",
      text: "2 an Wechselrichter A ist schwach: an den letzten 3 auswertbaren Tagen zusammen nur 40 % der Leistung, die nach den anderen Strings zu erwarten ist (Schwelle 60 %).",
    });
  });

  test.each<[string, Record<string, number[]>, string[]]>([
    [
      "small strings and changing weather are fine",
      { "A/1": [900, 300, 600], "A/2": [450, 150, 300], "B/1": [900, 300, 600] },
      ["ok", "ok", "ok"],
    ],
    [
      "dark days say nothing",
      { "A/1": [900, 9, 9, 9], "A/2": [450, 0, 0, 0], "B/1": [900, 9, 9, 9] },
      ["ok", "ok", "ok"],
    ],
    [
      "two bad days are not enough",
      { "A/1": [900, 900, 900], "A/2": [450, 0, 0], "B/1": [900, 900, 900] },
      ["ok", "unknown", "ok"],
    ],
    [
      "a silent inverter is not a matter of its strings",
      { "A/1": [900, 0, 0, 0], "A/2": [450, 0, 0, 0], "B/1": [900, 900, 900, 900] },
      ["ok", "ok", "ok"],
    ],
    [
      "a second weak string does not hide the first",
      { "A/1": steady(300, 3), "A/2": steady(450, 3), "B/1": steady(900, 3), "C/1": steady(900, 3) },
      ["problem", "ok", "ok", "unknown"],
    ],
    [
      "a new inverter does not make the others weak",
      { ...usual, "C/1": steady(4000), "C/2": steady(4000) },
      ["ok", "ok", "ok", "unknown", "unknown"],
    ],
  ])("%s", (_, recent, expected) => {
    expect(states(recent, usual)).toEqual(expected);
  });

  test("unused inputs, too few reference days and a single string are not judged", () => {
    const recent = { "A/1": steady(900, 3), "A/2": steady(0, 3), "B/1": steady(900, 3) };
    expect(states(recent, { ...usual, "A/2": steady(1) })[1]).toBe("unknown");
    const short = { "A/1": steady(1000, 4), "A/2": steady(1000, 4), "B/1": steady(1000, 4) };
    expect(states(recent, short)).toEqual(["unknown", "unknown", "unknown"]);
    expect(states({ "A/1": steady(100, 3) }, { "A/1": steady(1000) })).toEqual(["unknown"]);
  });
});

describe("monitor", () => {
  let store: ConfigStore;
  let db: MemoryDatabase;
  let now: DateTime;
  let monitor: AlertMonitor;
  let sent: string[];

  /** Two values per day, in the hours around midnight and noon, for the days up to `now`. */
  const produce = async (from: number, to: number, watts: Record<string, number>) => {
    const points: PointData[] = [];
    for (let n = from; n >= to; n--)
      for (const hour of [0, 12]) {
        const time = now.startOf("day").minus({ days: n }).set({ hour }).toUTC().toISO()!;
        const float = (value: number) => ({ type: "float" as const, value });
        for (const [string, w] of Object.entries(watts)) {
          const tags = { system: "Dach", inverter: "WR 1", group: "g", string };
          const value = hour === 12 ? w : 0;
          points.push({
            measurement: "solarlog_min_strings",
            tags,
            time,
            fields: { Pdc: float(value), Udc: float(400) },
          });
        }
        points.push({
          measurement: "solarlog_min",
          tags: { system: "Dach", inverter: "WR 1", group: "g" },
          time,
          fields: { Pac: float(1000), Eday: float(0), temperature: float(0) },
        });
      }
    await db.write(points);
  };
  const kinds = () => monitor.active.map((a) => a.kind);

  beforeEach(async () => {
    const dir = mkdtempSync(join(tmpdir(), "sl-strings-"));
    // The reference days include the change to daylight saving time.
    now = DateTime.fromISO("2024-04-20T13:00:00", { zone: Z });
    sent = [];
    store = await ConfigStore.create(dir);
    const memory = memoryConfig("m");
    db = memory.db;
    await store.createDatabase(memory.config);
    await store.createInstallation({ name: "Dach", source: { type: "local", directory: "/d" } });
    await store.updateNotifications({
      pushover: { enabled: true, token: "a".repeat(30), userKey: "u".repeat(30) },
    });
    monitor = await AlertMonitor.open(dir, {
      store,
      live: new LiveData(Z, 0, () => now),
      reference: new ReferenceData(Z, { openMeteo: "http://127.0.0.1:1", pvgis: "http://127.0.0.1:1" }),
      status: () => ({ lastSuccessAt: now.toUTC().toISO() }) as ImportStatus,
      zone: Z,
      logger: silentLogger,
      now: () => now,
      send: async (_channel, _settings, message) => void sent.push(message.text),
    });
  });

  test("starts after three days, lasts as long as the defect and ends with it", async () => {
    await produce(50, 3, { "String 1": 1000, "String 2": 800 });
    await produce(2, 0, { "String 1": 1000, "String 2": 300 });
    await monitor.check();
    expect(kinds()).toEqual([]); // today does not count yet

    now = now.plus({ days: 1 });
    await produce(0, 0, { "String 1": 1000, "String 2": 300 });
    await monitor.check();
    expect(kinds()).toEqual(["string"]);
    expect(sent).toEqual([expect.stringMatching(/^Dach: String 2 an Wechselrichter WR 1 .* nur 38 %/)]);

    now = now.plus({ days: 60 });
    await produce(59, 0, { "String 1": 1000, "String 2": 300 });
    await monitor.check();
    expect(kinds()).toEqual(["string"]);

    now = now.plus({ days: 2 });
    await produce(1, 0, { "String 1": 1000, "String 2": 800 });
    await monitor.check();
    expect(kinds()).toEqual([]);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain("Der String liefert wieder so viel wie erwartet. (String 2, WR 1)");
  });

  test("a string that is no longer stored drops its warning silently", async () => {
    await produce(50, 4, { "String 1": 1000, "String 2": 800 });
    await produce(3, 0, { "String 1": 1000, "String 2": 300 });
    await monitor.check();
    expect(kinds()).toEqual(["string"]);
    now = now.plus({ days: 20 });
    await produce(19, 0, { Süd: 1000, West: 800 });
    await monitor.check();
    expect(kinds()).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  test("curves of one day", async () => {
    await produce(1, 0, { "String 10": 5, "String 2": 7 });
    const live = new LiveData(Z, 0, () => now);
    const { date, series } = await live.strings(store.databases[0]!, "Dach", "2024-04-19")!;
    expect(date).toBe("2024-04-19");
    expect(series.map((s) => s.string)).toEqual(["String 2", "String 10"]);
    expect(series[0]!.points).toEqual([
      ["2024-04-18T22:00:00.000Z", 0, 400],
      ["2024-04-19T10:00:00.000Z", 7, 400],
    ]);
  });
});
