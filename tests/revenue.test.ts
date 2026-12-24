import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DateTime } from "luxon";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { openConfig } from "../src/config/open.ts";
import { buildInstallation, CONFIG_VERSION, ValidationError } from "../src/config/schema.ts";
import { registerLiveRoutes } from "../src/http/routes/live.ts";
import { LiveData } from "../src/live.ts";
import { ReferenceData } from "../src/reference.ts";
import { computeRevenue, valuePerKwh } from "../src/revenue.ts";
import { importResult, startTestApp, type TestApp } from "./appHelpers.ts";
import { memoryConfig } from "./memoryDatabase.ts";

const base = { name: "Dach", source: { type: "local", directory: "/d" } };
const build = (plant: unknown, existing?: ReturnType<typeof buildInstallation>) =>
  buildInstallation({ ...base, plant }, existing, [], "1");
const fieldsOf = (plant: unknown) => {
  try {
    build(plant);
  } catch (err) {
    if (err instanceof ValidationError) return err.fields;
    throw err;
  }
  return {};
};

describe("plant facts", () => {
  test("empty values are not stored", () => {
    expect(build(undefined)).not.toHaveProperty("plant");
    expect(build({ feedInTariff: "", cost: null, commissionedOn: "" })).not.toHaveProperty("plant");
  });

  test("decimal comma and point", () => {
    expect(
      build({ feedInTariff: "8,11", peakPower: "9.8", cost: 12500, commissionedOn: "2019-05-02" }).plant,
    ).toEqual({ feedInTariff: 8.11, peakPower: 9.8, cost: 12500, commissionedOn: "2019-05-02" });
    expect(build({ feedInTariff: "0.082" }).plant).toEqual({ feedInTariff: 0.082 });
  });

  test("left out keeps, given replaces", () => {
    const stored = build({ feedInTariff: 8, cost: 100 });
    expect(build(undefined, stored).plant).toEqual({ feedInTariff: 8, cost: 100 });
    expect(build({ feedInTariff: 9 }, stored).plant).toEqual({ feedInTariff: 9 });
    expect(build({}, stored)).not.toHaveProperty("plant");
  });

  test.each([
    [{ cost: "12.500", feedInTariff: 8 }, "plant.cost"],
    [{ cost: "12.500,50", feedInTariff: 8 }, "plant.cost"],
    [{ feedInTariff: "acht" }, "plant.feedInTariff"],
    [{ feedInTariff: "-1" }, "plant.feedInTariff"],
    [{ peakPower: 0 }, "plant.peakPower"],
    [{ commissionedOn: "2024-02-30" }, "plant.commissionedOn"],
    [{ cost: 100 }, "plant.feedInTariff"],
    [{ selfConsumption: 30, feedInTariff: 8 }, "plant.electricityPrice"],
    ["x", "plant"],
  ])("%j is refused", (plant, field) => {
    expect(Object.keys(fieldsOf(plant))).toEqual([field]);
  });
});

describe("revenue", () => {
  const today = "2024-06-21";
  const yields: [string, number][] = [
    ["2023-06-22", 1_000_000],
    ["2024-05-31", 20_000],
    ["2024-06-01", 30_000],
    ["2024-06-21", 10_000],
  ];

  test("today, month, year and total", () => {
    const r = computeRevenue({ feedInTariff: 10 }, yields, today)!;
    expect(r.today).toBeCloseTo(1);
    expect(r.month).toBeCloseTo(4);
    expect(r.year).toBeCloseTo(6);
    expect(r.total).toBeCloseTo(106);
    expect(r).toMatchObject({ since: "2023-06-22", incomplete: false, estimated: false, payback: null });
  });

  test("no tariff, no amounts; a tariff of 0 counts", () => {
    expect(computeRevenue({ peakPower: 5 }, yields, today)).toBeNull();
    expect(computeRevenue(undefined, yields, today)).toBeNull();
    expect(computeRevenue({ feedInTariff: 0 }, yields, today)?.total).toBe(0);
  });

  test("self-consumed share is worth the electricity price", () => {
    expect(valuePerKwh({ feedInTariff: 8, selfConsumption: 25, electricityPrice: 32 })).toBeCloseTo(0.14);
  });

  test("payback with a forecast after a full year", () => {
    const r = computeRevenue({ feedInTariff: 10, cost: 212 }, yields, today)!;
    expect(r.payback).toEqual({ cost: 212, share: expect.closeTo(0.5), expectedOn: "2025-06-21" });
    const short = computeRevenue({ feedInTariff: 10, cost: 212 }, yields.slice(1), today)!;
    expect(short.payback!.expectedOn).toBeNull();
    const done = computeRevenue({ feedInTariff: 10, cost: 50 }, yields, today)!;
    expect(done.payback).toMatchObject({ share: expect.closeTo(2.12), expectedOn: null });
  });

  test("yields that start later than the plant", () => {
    const at = (commissionedOn: string) =>
      computeRevenue({ feedInTariff: 10, commissionedOn }, yields, today)!.incomplete;
    expect(at("2020-01-01")).toBe(true);
    expect(at("2023-06-01")).toBe(false);
  });

  test("no data", () => {
    expect(computeRevenue({ feedInTariff: 10, cost: 5 }, [], today)).toMatchObject({
      total: 0,
      since: null,
      payback: { share: 0, expectedOn: null },
    });
  });
});

describe("GET /api/installations/:id/revenue", () => {
  let t: TestApp;
  beforeEach(async () => {
    const live = new LiveData("Europe/Berlin", 60_000, () =>
      DateTime.fromISO("2024-06-21T12:00:00", { zone: "Europe/Berlin" }),
    );
    t = await startTestApp(
      async () => importResult(),
      (app, store) => registerLiveRoutes(app, store, live, new ReferenceData("Europe/Berlin")),
    );
  });
  afterEach(() => t.close());

  test("sums all inverters over all years", async () => {
    const { db, config } = memoryConfig("m");
    await t.store.createDatabase(config);
    const day = (time: string, inverter: string, value: number) => ({
      measurement: "solarlog_day",
      tags: { system: "Dach", inverter, group: "g" },
      time,
      fields: { Eday: { type: "int" as const, value }, PacMax: { type: "int" as const, value: 0 } },
    });
    await db.write([
      day("2010-06-20T22:00:00Z", "WR 1", 40_000),
      day("2024-06-20T22:00:00Z", "WR 1", 10_000),
      day("2024-06-20T22:00:00Z", "WR 2", 20_000),
    ]);
    const { id } = await t.store.createInstallation({ ...base, enabled: false });
    const url = `/api/installations/${id}/revenue`;
    expect((await t.api({ url })).json()).toEqual({ revenue: null });
    expect(db.queries).toBe(0);

    await t.store.updateInstallation(id, { plant: { feedInTariff: 10 } });
    const { revenue } = (await t.api({ url })).json();
    expect(revenue).toMatchObject({
      since: "2010-06-21",
      today: expect.closeTo(3),
      total: expect.closeTo(7),
    });
    expect((await t.api({ url: "/api/installations/nope/revenue" })).statusCode).toBe(404);
  });
});

test("a config of version 2 is upgraded with a backup", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sl-plant-"));
  const text = JSON.stringify({
    version: 2,
    databases: [],
    installations: [{ id: "a", enabled: true, intervalSeconds: 600, ...base }],
  });
  writeFileSync(join(dir, "config.json"), text);
  const { store, notices } = await openConfig(dir, {});
  expect(store.installations[0]).toEqual({ id: "a", enabled: true, intervalSeconds: 600, ...base });
  expect(JSON.parse(readFileSync(join(dir, "config.json"), "utf8")).version).toBe(CONFIG_VERSION);
  expect(readFileSync(join(dir, "config.v2.json"), "utf8")).toBe(text);
  expect(notices.join()).toContain("config version 2");
});
