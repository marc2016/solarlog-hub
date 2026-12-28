import { DateTime } from "luxon";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { getDriver } from "../src/database/registry.ts";
import { registerLiveRoutes } from "../src/http/routes/live.ts";
import { LiveData } from "../src/live.ts";
import { ReferenceData } from "../src/reference.ts";
import type { PointData } from "../src/model.ts";
import { importResult, influxInput, startTestApp, type TestApp } from "./appHelpers.ts";
import { respondCsv, respondError, startInfluxStub, type InfluxStub } from "./influxStub.ts";
import { memoryConfig } from "./memoryDatabase.ts";

const Z = "Europe/Berlin";
const fixedNow = () => DateTime.fromISO("2023-10-29T15:00:00", { zone: Z });

describe("LiveData day bounds", () => {
  const live = new LiveData(Z, 60_000, fixedNow);
  test("today by default", () => {
    const b = live.dayBounds(undefined)!;
    expect(b.date).toBe("2023-10-29");
  });
  test("DST change day has 25 hours", () => {
    const b = live.dayBounds("2023-10-29")!;
    expect(b.start.toUTC().toISO()).toBe("2023-10-28T22:00:00.000Z");
    expect(b.stop.toUTC().toISO()).toBe("2023-10-29T23:00:00.000Z");
  });
  test.each(["2024-13-40", "2024-02-30", "yesterday", "21.06.2024"])("invalid date %s", (d) => {
    expect(live.dayBounds(d)).toBeNull();
  });
});

describe("live-data API (stubbed InfluxDB)", () => {
  let t: TestApp;
  let stub: InfluxStub;
  let id: string;
  let liveData: LiveData;

  beforeEach(async () => {
    stub = await startInfluxStub();
    liveData = new LiveData(Z, 60_000, fixedNow);
    t = await startTestApp(
      async () => importResult(),
      (app, store) => registerLiveRoutes(app, store, liveData, new ReferenceData(Z)),
    );
    await t.store.createDatabase(influxInput(stub.url));
    id = (
      await t.store.createInstallation({
        name: "Dach",
        enabled: false,
        source: { type: "local", directory: "/d" },
      })
    ).id;
  });
  afterEach(async () => {
    await t.close();
    await stub.close();
  });

  const queries = () =>
    stub.requests.filter((r) => r.path === "/api/v2/query").map((r) => JSON.parse(r.body).query as string);

  test("current values with totals", async () => {
    stub.queryRows = [
      { _time: "2023-10-29T11:05:00Z", _field: "Pac", _value: "3000", inverter: "WR 01", group: "Süd" },
      { _time: "2023-10-29T11:05:00Z", _field: "Eday", _value: "12000", inverter: "WR 01", group: "Süd" },
      { _time: "2023-10-29T11:05:00Z", _field: "temperature", _value: "41", inverter: "WR 01", group: "Süd" },
      { _time: "2023-10-29T11:00:00Z", _field: "Pac", _value: "2500", inverter: "WR 01", group: "Nord" },
      { _time: "2023-10-29T11:00:00Z", _field: "Eday", _value: "11000", inverter: "WR 01", group: "Nord" },
    ];
    const res = await t.api({ url: `/api/installations/${id}/live` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      dataTime: "2023-10-29T11:05:00.000Z",
      lastRecordAt: "2023-10-29T11:05:00.000Z",
      totalPac: 5500,
      totalEday: 23000,
      inverters: [
        {
          inverter: "WR 01",
          group: "Nord",
          time: "2023-10-29T11:00:00.000Z",
          pac: 2500,
          eday: 11000,
          temperature: 0,
        },
        {
          inverter: "WR 01",
          group: "Süd",
          time: "2023-10-29T11:05:00.000Z",
          pac: 3000,
          eday: 12000,
          temperature: 41,
        },
      ],
    });
    expect(queries()[0]).toContain('r.system == "Dach"');
    expect(queries()[0]).toContain("range(start: 2023-10-28T14:00:00.000Z)");
  });

  test("no recent data", async () => {
    stub.queryRows = [];
    expect((await t.api({ url: `/api/installations/${id}/live` })).json()).toEqual({
      dataTime: null,
      lastRecordAt: null,
      totalPac: 0,
      totalEday: 0,
      inverters: [],
    });
  });

  test("only old data: no values, but the time of the last record", async () => {
    const { db, config } = memoryConfig("Speicher");
    await db.write([
      {
        measurement: "solarlog_min",
        tags: { group: "g", inverter: "WR 01", system: "Dach" },
        time: "2023-01-23T07:20:00Z",
        fields: {
          Pac: { type: "float", value: 700 },
          Eday: { type: "float", value: 900 },
          temperature: { type: "int", value: 20 },
        },
      },
    ]);
    await t.store.createDatabase(config);
    await t.store.updateDatabase(t.store.databases[0]!.id, { enabled: false });
    expect((await t.api({ url: `/api/installations/${id}/live` })).json()).toEqual({
      dataTime: null,
      lastRecordAt: "2023-01-23T07:20:00.000Z",
      totalPac: 0,
      totalEday: 0,
      inverters: [],
    });
  });

  test("power curve for today with local-day bounds and 10-minute means", async () => {
    stub.queryRows = [
      { _time: "2023-10-29T10:10:00Z", _value: "120.5", inverter: "WR 01", group: "nogroup" },
      { _time: "2023-10-29T10:00:00Z", _value: "100", inverter: "WR 01", group: "nogroup" },
    ];
    const res = await t.api({ url: `/api/installations/${id}/power` });
    expect(res.json()).toEqual({
      date: "2023-10-29",
      series: [
        {
          inverter: "WR 01",
          group: "nogroup",
          points: [
            ["2023-10-29T10:00:00.000Z", 100],
            ["2023-10-29T10:10:00.000Z", 120.5],
          ],
        },
      ],
    });
    const q = queries()[0]!;
    expect(q).toContain("range(start: 2023-10-28T22:00:00.000Z, stop: 2023-10-29T23:00:00.000Z)");
    expect(q).toContain("aggregateWindow(every: 10m, fn: mean");
  });

  test("power curve for another day; invalid date is 400", async () => {
    stub.queryRows = [];
    expect((await t.api({ url: `/api/installations/${id}/power?date=2024-06-21` })).json()).toEqual({
      date: "2024-06-21",
      series: [],
    });
    expect(queries()[0]).toContain("range(start: 2024-06-20T22:00:00.000Z, stop: 2024-06-21T22:00:00.000Z)");
    expect((await t.api({ url: `/api/installations/${id}/power?date=2024-13-40` })).statusCode).toBe(400);
  });

  test("curves per string join power and voltage", async () => {
    const row = { inverter: "WR 01", group: "nogroup", string: "String 1", _time: "2023-10-29T10:00:00Z" };
    stub.queryRows = [
      { ...row, _field: "Udc", _value: "441.5" },
      { ...row, _field: "Pdc", _value: "1200" },
    ];
    const res = await t.api({ url: `/api/installations/${id}/strings` });
    expect(res.json()).toEqual({
      date: "2023-10-29",
      series: [
        {
          inverter: "WR 01",
          group: "nogroup",
          string: "String 1",
          points: [["2023-10-29T10:00:00.000Z", 1200, 441.5]],
        },
      ],
    });
    expect((await t.api({ url: `/api/installations/${id}/strings?date=2024-13-40` })).statusCode).toBe(400);
  });

  test("daily yield: totals per local day, oldest first", async () => {
    stub.queryRows = [
      { _time: "2023-10-27T22:00:00Z", _value: "20000", inverter: "WR 02", group: "g" },
      { _time: "2023-10-26T22:00:00Z", _value: "10000", inverter: "WR 01", group: "g" },
      { _time: "2023-10-27T22:00:00Z", _value: "15000", inverter: "WR 01", group: "g" },
    ];
    const res = await t.api({ url: `/api/installations/${id}/yield` });
    expect(res.json()).toEqual({
      days: 30,
      total: [
        ["2023-10-27", 10000],
        ["2023-10-28", 35000],
      ],
      series: [
        {
          inverter: "WR 01",
          group: "g",
          points: [
            ["2023-10-27", 10000],
            ["2023-10-28", 15000],
          ],
        },
        { inverter: "WR 02", group: "g", points: [["2023-10-28", 20000]] },
      ],
    });
    expect(queries()[0]).toContain("range(start: 2023-09-29T22:00:00.000Z)");
    expect(queries()[0]).toContain('"solarlog_day"');
  });

  test("days parameter bounds", async () => {
    expect((await t.api({ url: `/api/installations/${id}/yield?days=0` })).statusCode).toBe(400);
    expect((await t.api({ url: `/api/installations/${id}/yield?days=367` })).statusCode).toBe(400);
    stub.queryRows = [];
    expect((await t.api({ url: `/api/installations/${id}/yield?days=7` })).json().days).toBe(7);
  });

  test("results are cached for 60 s", async () => {
    stub.queryRows = [
      { _time: "2023-10-29T11:05:00Z", _field: "Pac", _value: "3000", inverter: "WR 01", group: "Süd" },
    ];
    await t.api({ url: `/api/installations/${id}/live` });
    await t.api({ url: `/api/installations/${id}/live` });
    expect(queries()).toHaveLength(1);
  });

  test("invalidate drops the cache of one installation only", async () => {
    stub.queryRows = [
      { _time: "2023-10-29T11:05:00Z", _field: "Pac", _value: "3000", inverter: "WR 01", group: "Süd" },
    ];
    const other = (
      await t.store.createInstallation({
        name: "Scheune",
        enabled: false,
        source: { type: "local", directory: "/s" },
      })
    ).id;
    await t.api({ url: `/api/installations/${id}/live` });
    await t.api({ url: `/api/installations/${other}/live` });
    liveData.invalidate("Dach");
    await t.api({ url: `/api/installations/${id}/live` });
    await t.api({ url: `/api/installations/${other}/live` });
    expect(queries()).toHaveLength(3);
  });

  test("unknown installation is 404, InfluxDB error is 502", async () => {
    expect((await t.api({ url: "/api/installations/nope/live" })).statusCode).toBe(404);
    stub.handlers.set("/api/v2/query", (_r, res) => respondError(res, 500, "boom"));
    const res = await t.api({ url: `/api/installations/${id}/live` });
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toContain("boom");
    stub.handlers.set("/api/v2/query", (_r, res) => respondCsv(res, []));
    expect((await t.api({ url: `/api/installations/${id}/live` })).statusCode).toBe(200); // failures are not cached
  });

  test("reads from the first enabled database; none is 502", async () => {
    stub.queryRows = [];
    const [influx] = t.store.databases;
    const { db, config } = memoryConfig("Zweite");
    await db.write([
      {
        measurement: "solarlog_min",
        tags: { group: "g", inverter: "WR 01", system: "Dach" },
        time: "2023-10-29T13:00:00Z",
        fields: {
          Pac: { type: "float", value: 700 },
          Eday: { type: "float", value: 900 },
          temperature: { type: "int", value: 20 },
        },
      },
    ]);
    const second = await t.store.createDatabase(config);
    const live = () => t.api({ url: `/api/installations/${id}/live` });
    expect((await live()).json().totalPac).toBe(0);
    await t.store.updateDatabase(influx!.id, { enabled: false });
    expect((await live()).json()).toMatchObject({ totalPac: 700, totalEday: 900 });
    await t.store.deleteDatabase(second.id);
    const none = await live();
    expect(none.statusCode).toBe(502);
    expect(none.json().error).toBe("Es ist keine Datenbank eingerichtet");
  });

  test("coverage of the stored data", async () => {
    const { db, config } = memoryConfig("Speicher");
    const tags = { group: "g", inverter: "WR 01", system: "Dach" };
    const minute = (time: string): PointData => ({
      measurement: "solarlog_min",
      tags,
      time,
      fields: { Pac: { type: "float", value: 1 } },
    });
    await db.write([
      {
        measurement: "solarlog_day",
        tags,
        time: "2023-10-23T22:00:00Z",
        fields: { Eday: { type: "float", value: 9000 } },
      },
      minute("2023-10-25T10:05:00Z"),
      minute("2023-10-27T10:05:00Z"),
      minute("2023-10-28T10:05:00Z"),
      { ...minute("2023-10-20T10:05:00Z"), tags: { ...tags, system: "Scheune" } },
    ]);
    await t.store.updateDatabase(t.store.databases[0]!.id, { enabled: false });
    await t.store.createDatabase(config);
    const url = `/api/installations/${id}/coverage`;
    expect((await t.api({ url })).json()).toMatchObject({
      firstRecord: "2023-10-25T10:05:00.000Z",
      lastRecord: "2023-10-28T10:05:00.000Z",
      firstYield: "2023-10-24",
      since: "2023-10-24",
      total: { days: 5, recorded: 3, yieldOnly: 1, missing: 1 },
      gaps: [
        { from: "2023-10-26", to: "2023-10-26", kind: "missing" },
        { from: "2023-10-24", to: "2023-10-24", kind: "yieldOnly" },
      ],
    });
    expect((await t.api({ url: "/api/installations/nope/coverage" })).statusCode).toBe(404);
  });

  test("coverage reports a failing database", async () => {
    stub.handlers.set("/api/v2/query", (_r, res) => respondError(res, 500, "boom"));
    const res = await t.api({ url: `/api/installations/${id}/coverage` });
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toContain("boom");
  });

  test("requires a session", async () => {
    expect((await t.app.inject({ url: `/api/installations/${id}/live` })).statusCode).toBe(401);
  });
});

const REAL = process.env.INFLUX_TEST_URL;
describe.skipIf(!REAL)("live queries against a real InfluxDB 2", () => {
  const influx = {
    id: "real",
    enabled: true,
    ...influxInput(REAL!, { token: process.env.INFLUX_TEST_TOKEN ?? "" }),
  };
  const system = `live-test-${Date.now()}`;

  test("live, power and yield return the written data", async () => {
    const now = DateTime.now().setZone(Z);
    const mk = (m: string, inverter: string, time: DateTime, fields: PointData["fields"]): PointData => ({
      measurement: m,
      tags: { group: "Süd", inverter, system },
      time: time.toUTC().toFormat("yyyy-MM-dd'T'HH:mm:ss'Z'"),
      fields,
    });
    const t1 = now.minus({ minutes: 20 }).startOf("minute");
    const t2 = now.minus({ minutes: 5 }).startOf("minute");
    const f = (pac: number, eday: number) => ({
      Pac: { type: "float" as const, value: pac },
      Eday: { type: "float" as const, value: eday },
      temperature: { type: "int" as const, value: 30 },
    });
    const writer = getDriver("influxdb2").open(influx.settings);
    await writer.write([
      mk("solarlog_min", "WR 01", t1, f(1000, 5000)),
      mk("solarlog_min", "WR 01", t2, f(3000, 6000)),
      mk("solarlog_min", "WR 02", t2, f(2000, 4000)),
      mk("solarlog_day", "WR 01", now.startOf("day").minus({ days: 1 }), {
        Eday: { type: "float", value: 30000 },
        PacMax: { type: "float", value: 0 },
      }),
      mk("solarlog_day", "WR 02", now.startOf("day").minus({ days: 1 }), {
        Eday: { type: "float", value: 20000 },
        PacMax: { type: "float", value: 0 },
      }),
    ]);
    await writer.close();

    const live = new LiveData(Z, 0);
    const values = await live.live(influx, system);
    expect(values.totalPac).toBe(5000);
    expect(values.totalEday).toBe(10000);
    expect(values.dataTime).toBe(t2.toUTC().toISO());
    expect(values.inverters.map((i) => [i.inverter, i.pac, i.temperature])).toEqual([
      ["WR 01", 3000, 30],
      ["WR 02", 2000, 30],
    ]);

    const power = await live.power(influx, system, undefined)!;
    const wr1 = power.series.find((s) => s.inverter === "WR 01")!;
    expect(wr1.points.length).toBeGreaterThanOrEqual(1);
    expect(wr1.points.flatMap(([, v]) => v).every((v) => v >= 1000 && v <= 3000)).toBe(true);

    const reader = getDriver("influxdb2").open(influx.settings);
    expect((await reader.firstRecord(system))!.toMillis()).toBe(t1.toMillis());
    expect((await reader.lastRecord(system))!.toMillis()).toBe(t2.toMillis());
    const hours = (await reader.recordedHours(system)).map((h) => h.toMillis()).sort((a, b) => a - b);
    expect(hours).toEqual([...new Set([t1, t2].map((h) => h.toUTC().startOf("hour").toMillis()))]);

    const yieldData = await live.yield(influx, system, 7);
    expect(yieldData.total).toEqual([[now.minus({ days: 1 }).toISODate(), 50000]]);
  });

  test("strings: curves of a day and daily means across daylight saving time", async () => {
    const point = (string: string, time: string, pdc: number): PointData => ({
      measurement: "solarlog_min_strings",
      tags: { group: "Süd", inverter: "WR 01", string, system: `${system}-strings` },
      time,
      fields: { Pdc: { type: "float", value: pdc }, Udc: { type: "float", value: 400 } },
    });
    const db = getDriver("influxdb2").open(influx.settings);
    await db.write([
      point("String 1", "2024-03-29T10:00:00Z", 1000),
      point("String 1", "2024-03-29T10:05:00Z", 2000),
      point("String 2", "2024-03-29T10:00:00Z", 300),
      point("String 1", "2024-03-31T10:00:00Z", 500),
      point("String 1", "2024-04-01T10:00:00Z", 700),
    ]);
    await db.close();
    const live = new LiveData(Z, 0);
    const curves = await live.strings(influx, `${system}-strings`, "2024-03-29")!;
    expect(curves.series.map((s) => [s.string, s.points])).toEqual([
      ["String 1", [["2024-03-29T10:00:00.000Z", 1500, 400]]],
      ["String 2", [["2024-03-29T10:00:00.000Z", 300, 400]]],
    ]);
    const end = DateTime.fromISO("2024-04-02", { zone: Z });
    const days = await live.stringDays(influx, `${system}-strings`, end, 10);
    expect(days.map((s) => s.points)).toEqual([
      [
        ["2024-03-29", 1500],
        ["2024-03-31", 500],
        ["2024-04-01", 700],
      ],
      [["2024-03-29", 300]],
    ]);
  });
});
