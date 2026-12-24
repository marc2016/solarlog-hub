import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { DateTime } from "luxon";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { buildInstallation, ValidationError } from "../src/config/schema.ts";
import { registerLiveRoutes } from "../src/http/routes/live.ts";
import { LiveData } from "../src/live.ts";
import { ReferenceData } from "../src/reference.ts";
import { importResult, startTestApp, type TestApp } from "./appHelpers.ts";
import { memoryConfig, type MemoryDatabase } from "./memoryDatabase.ts";

const Z = "Europe/Berlin";
const SITE = { latitude: 51.3397, longitude: 9.4789, tilt: 30, azimuth: -45 };
const plant = { peakPower: 10, ...SITE };
const source = { type: "local", directory: "/d" };

describe("site of a plant", () => {
  const build = (p: unknown) =>
    buildInstallation({ name: "Dach", source, plant: p }, undefined, [], "1").plant;

  test("coordinates and angles as typed", () => {
    expect(
      build({ peakPower: 10, latitude: "51.340", longitude: "9,4789", tilt: "30", azimuth: "−45" }),
    ).toEqual({ peakPower: 10, latitude: 51.34, longitude: 9.4789, tilt: 30, azimuth: -45 });
  });

  test.each([
    [{ latitude: 51 }, ["plant.longitude"]],
    [{ tilt: 30 }, ["plant.azimuth", "plant.latitude", "plant.longitude", "plant.peakPower"]],
  ])("incomplete: %o", (input, missing) => {
    try {
      build(input);
      expect.unreachable();
    } catch (err) {
      expect(Object.keys((err as ValidationError).fields).sort()).toEqual(missing);
    }
  });
});

/** Stands in for Open-Meteo and PVGIS. */
class Services {
  requests: URL[] = [];
  /** W/m² for an hour (local ISO time), null = missing */
  irradiance: (time: string) => number | null = () => 100;
  status = 200;
  page = false;
  private server!: Server;
  urls = { openMeteo: "", pvgis: "" };

  async start() {
    this.server = createServer((req, res) => {
      const url = new URL(req.url!, "http://x");
      this.requests.push(url);
      res.writeHead(this.status, { "content-type": "application/json" });
      res.end(this.page ? "<!DOCTYPE html>" : JSON.stringify(this.answer(url)));
    });
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    this.urls = { openMeteo: `${base}/meteo`, pvgis: `${base}/pvgis` };
  }
  private answer(url: URL) {
    if (this.status !== 200) return { error: true, reason: "Daily limit exceeded", message: "overloaded" };
    if (url.pathname === "/pvgis")
      return {
        outputs: {
          monthly: {
            fixed: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, E_d: (i + 1) / 2, E_m: 1 })),
          },
        },
      };
    const time: string[] = [];
    const stop = DateTime.fromISO(url.searchParams.get("end_date")!, { zone: "utc" }).plus({ days: 1 });
    for (
      let t = DateTime.fromISO(url.searchParams.get("start_date")!, { zone: "utc" });
      t < stop;
      t = t.plus({ hours: 1 })
    )
      time.push(t.toFormat("yyyy-MM-dd'T'HH:mm"));
    return { hourly: { time, global_tilted_irradiance: time.map(this.irradiance) } };
  }
  async stop() {
    this.server.closeAllConnections();
    await new Promise((r) => this.server.close(r));
  }
}

describe("reference data", () => {
  const services = new Services();
  let now = 0;
  let reference: ReferenceData;
  beforeEach(async () => {
    Object.assign(services, { requests: [], status: 200, page: false, irradiance: () => 100 });
    await services.start();
    now = 0;
    reference = new ReferenceData(Z, services.urls, () => now);
  });
  afterEach(() => services.stop());

  test("daily yield is irradiation times the performance ratio; days with long gaps are left out", async () => {
    services.irradiance = (t) => (/^2024-06-20T1[0-3]/.test(t) ? null : 250);
    const days = await reference.dailyYields(SITE, "2024-06-19", "2024-06-21");
    expect([...days.keys()]).toEqual(["2024-06-19", "2024-06-21"]);
    expect(days.get("2024-06-19")).toBeCloseTo(24 * 0.25 * 0.8);
  });

  test("short gaps are filled from the hours around them", async () => {
    // 0 W until 10:00, 300 W from 12:00 on: 11:00 becomes 150 W
    services.irradiance = (t) => {
      const hour = Number(t.slice(11, 13));
      return hour === 11 ? null : hour < 11 ? 0 : 300;
    };
    const days = await reference.dailyYields(SITE, "2024-06-19", "2024-06-19");
    expect(days.get("2024-06-19")).toBeCloseTo((0.15 + 12 * 0.3) * 0.8);
  });

  test("a web page instead of data, as during maintenance", async () => {
    services.page = true;
    await expect(reference.monthlyAverages(SITE)).rejects.toThrow("liefert gerade keine Daten");
  });

  test("sends the rounded location and the angles", async () => {
    await reference.dailyYields(SITE, "2024-06-19", "2024-06-21");
    await reference.monthlyAverages(SITE);
    const [meteo, pvgis] = services.requests.map((u) => Object.fromEntries(u.searchParams));
    expect(meteo).toMatchObject({
      latitude: "51.34",
      longitude: "9.48",
      tilt: "30",
      azimuth: "-45",
      timezone: Z,
    });
    expect(pvgis).toMatchObject({ lat: "51.34", lon: "9.48", angle: "30", aspect: "-45", peakpower: "1" });
  });

  test("answers are cached, failures only shortly", async () => {
    await reference.monthlyAverages(SITE);
    await reference.monthlyAverages(SITE);
    expect(services.requests).toHaveLength(1);

    services.status = 429;
    const load = () => reference.dailyYields(SITE, "2024-06-19", "2024-06-21");
    await expect(load()).rejects.toThrow("Daily limit exceeded");
    await expect(load()).rejects.toThrow("Daily limit exceeded");
    expect(services.requests).toHaveLength(2);
    services.status = 200;
    now = 11 * 60_000;
    expect((await load()).size).toBe(3);
  });
});

describe("GET /api/installations/:id/comparison", () => {
  const services = new Services();
  let t: TestApp;
  let db: MemoryDatabase;
  beforeEach(async () => {
    Object.assign(services, { requests: [], status: 200, page: false, irradiance: () => 100 });
    await services.start();
    const live = new LiveData(Z, 60_000, () => DateTime.fromISO("2024-06-21T12:00:00", { zone: Z }));
    t = await startTestApp(
      async () => importResult(),
      (app, store) => registerLiveRoutes(app, store, live, new ReferenceData(Z, services.urls)),
    );
    const memory = memoryConfig("m");
    db = memory.db;
    await t.store.createDatabase(memory.config);
    const day = (system: string, date: string, value: number) => ({
      measurement: "solarlog_day",
      tags: { system, inverter: "WR 1", group: "g" },
      time: DateTime.fromISO(date, { zone: Z }).toUTC().toISO()!,
      fields: { Eday: { type: "int" as const, value }, PacMax: { type: "int" as const, value: 0 } },
    });
    await db.write([
      day("Dach", "2024-06-19", 9_600),
      day("Dach", "2024-06-20", 19_200),
      day("Dach", "2024-06-21", 5_000),
      day("Nachbar", "2024-06-20", 10_000),
    ]);
  });
  afterEach(async () => {
    await t.close();
    await services.stop();
  });
  const add = async (name: string, extra: object = {}) =>
    (await t.store.createInstallation({ name, enabled: false, source, ...extra })).id;
  const get = async (id: string) =>
    (await t.api({ url: `/api/installations/${id}/comparison` })).json().comparison;

  test("plants per kWp, expected yield and monthly average", async () => {
    const id = await add("Dach", { plant });
    await add("Nachbar", { plant: { peakPower: 5 }, observed: true });
    await add("Ohne Leistung");
    const c = await get(id);
    expect(c.days).toHaveLength(30);
    expect(c.days.at(-1)).toBe("2024-06-20"); // today is not complete
    expect(c.plants).toMatchObject([
      { name: "Dach", observed: false },
      { name: "Nachbar", observed: true },
    ]);
    expect(c.plants[0].values.slice(-3)).toEqual([null, 0.96, 1.92]);
    expect(c.plants[1].values.at(-1)).toBe(2);
    expect(c.expected.at(-1)).toBeCloseTo(1.92);
    expect(c.share).toBeCloseTo((0.96 + 1.92) / (2 * 1.92));
    expect(c.normal).toBe(3); // June
    expect(c.errors).toEqual([]);
  });

  test("without a site nothing is sent to the services", async () => {
    const c = await get(await add("Dach", { plant: { peakPower: 10 } }));
    expect(c).toMatchObject({ expected: null, share: null, normal: null, errors: [] });
    expect(services.requests).toHaveLength(0);
  });

  test("failed services leave the plants visible", async () => {
    services.status = 529;
    const c = await get(await add("Dach", { plant }));
    expect(c.plants[0].values.at(-1)).toBe(1.92);
    expect(c).toMatchObject({ expected: null, share: null, normal: null });
    expect(c.errors).toHaveLength(2);
  });

  test("no comparison without the power", async () => {
    expect(await get(await add("Dach"))).toBeNull();
  });
});
