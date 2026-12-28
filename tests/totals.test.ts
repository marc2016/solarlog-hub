import { DateTime } from "luxon";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { registerLiveRoutes } from "../src/http/routes/live.ts";
import { LiveData } from "../src/live.ts";
import { ReferenceData } from "../src/reference.ts";
import { importResult, startTestApp, type TestApp } from "./appHelpers.ts";
import { type MemoryDatabase, memoryConfig } from "./memoryDatabase.ts";

const Z = "Europe/Berlin";

describe("GET /api/totals", () => {
  let t: TestApp;
  let db: MemoryDatabase;

  beforeEach(async () => {
    const live = new LiveData(Z, 60_000, () => DateTime.fromISO("2024-06-21T12:00:00", { zone: Z }));
    t = await startTestApp(
      async () => importResult(),
      (app, store) => registerLiveRoutes(app, store, live, new ReferenceData(Z)),
    );
  });
  afterEach(() => t.close());

  const useDatabase = async () => {
    const memory = memoryConfig("m");
    db = memory.db;
    await t.store.createDatabase(memory.config);
  };
  const add = (name: string, extra: Record<string, unknown> = {}) =>
    t.store.createInstallation({
      name,
      enabled: false,
      source: { type: "local", directory: `/${name}` },
      ...extra,
    });
  const tags = (system: string, inverter: string) => ({ system, inverter, group: "g" });
  const minute = (system: string, local: string, pac: number, eday: number, inverter = "WR 1") => ({
    measurement: "solarlog_min",
    tags: tags(system, inverter),
    time: DateTime.fromISO(local, { zone: Z }).toUTC().toFormat("yyyy-MM-dd'T'HH:mm:ss'Z'"),
    fields: {
      Pac: { type: "float" as const, value: pac },
      Eday: { type: "float" as const, value: eday },
      temperature: { type: "int" as const, value: 20 },
    },
  });
  const day = (system: string, date: string, eday: number, inverter = "WR 1") => ({
    measurement: "solarlog_day",
    tags: tags(system, inverter),
    time: DateTime.fromISO(date, { zone: Z }).toUTC().toFormat("yyyy-MM-dd'T'HH:mm:ss'Z'"),
    fields: { Eday: { type: "float" as const, value: eday } },
  });
  const totals = () => t.api({ url: "/api/totals" });

  test("adds up own plants, without observed ones", async () => {
    await useDatabase();
    await add("Dach", { plant: { feedInTariff: 10 } });
    await add("Scheune");
    await add("Nachbar", { observed: true, plant: { feedInTariff: 10 } });
    await db.write([
      minute("Dach", "2024-06-21T11:50", 1000, 5_000, "WR 1"),
      minute("Dach", "2024-06-21T11:50", 2000, 7_000, "WR 2"),
      minute("Scheune", "2024-06-21T11:45", 2000, 9_000),
      minute("Nachbar", "2024-06-21T11:50", 1000, 4_000),
      day("Dach", "2023-12-31", 1_000_000),
      day("Dach", "2024-01-01", 3_000),
      day("Dach", "2024-06-01", 20_000),
      day("Scheune", "2024-05-31", 30_000),
      // Newer than the current values
      day("Scheune", "2024-06-21", 10_000),
      day("Nachbar", "2024-06-01", 50_000),
    ]);
    const res = await totals();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      installations: 2,
      power: 5000,
      energy: { today: 22_000, month: 42_000, year: 75_000 },
      revenue: {
        today: expect.closeTo(1.2),
        month: expect.closeTo(3.2),
        year: expect.closeTo(3.5),
        installations: 1,
        estimated: false,
      },
      withoutToday: [],
      failed: [],
    });
  });

  test("values of yesterday evening are not those of today", async () => {
    await useDatabase();
    await add("Dach");
    await add("Scheune");
    await db.write([
      minute("Dach", "2024-06-21T11:50", 1000, 5_000, "WR 1"),
      minute("Dach", "2024-06-20T21:00", 40, 8_000, "WR 2"),
      minute("Scheune", "2024-06-20T21:00", 50, 9_000),
      day("Scheune", "2024-06-20", 9_000),
    ]);
    expect((await totals()).json()).toMatchObject({
      power: 1000,
      energy: { today: 5_000, month: 14_000, year: 14_000 },
      revenue: null,
      withoutToday: ["Scheune"],
    });
  });

  test("an assumed self-consumption is marked", async () => {
    await useDatabase();
    await add("Dach", { plant: { feedInTariff: 8, selfConsumption: 25, electricityPrice: 32 } });
    await db.write([day("Dach", "2024-06-21", 10_000)]);
    expect((await totals()).json().revenue).toMatchObject({ today: expect.closeTo(1.4), estimated: true });
  });

  test("a plant that cannot be read is named, and the others count", async () => {
    await useDatabase();
    await add("Dach");
    await add("Scheune");
    await db.write([minute("Dach", "2024-06-21T11:50", 1000, 5_000)]);
    const dailyYield = db.dailyYield.bind(db);
    const spy = vi.spyOn(db, "dailyYield").mockImplementation(async (system, start) => {
      if (system === "Scheune") throw new Error("timeout");
      return dailyYield(system, start);
    });
    expect((await totals()).json()).toMatchObject({
      installations: 2,
      power: 1000,
      withoutToday: [],
      failed: [{ name: "Scheune", error: "timeout" }],
    });

    await add("Werkstatt", { observed: true });
    spy.mockRejectedValue(new Error("boom"));
    await t.store.deleteInstallation(t.store.installations.find((i) => i.name === "Dach")!.id);
    const res = await totals();
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toContain("boom");
  });

  test("without plants, without a database and without a session", async () => {
    expect((await totals()).statusCode).toBe(502);
    await useDatabase();
    expect((await totals()).json()).toMatchObject({ installations: 0, power: 0, revenue: null });
    expect((await t.app.inject({ url: "/api/totals" })).statusCode).toBe(401);
  });
});
