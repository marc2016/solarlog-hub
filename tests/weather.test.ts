import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DateTime } from "luxon";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { buildInstallation, ValidationError } from "../src/config/schema.ts";
import { ConfigStore } from "../src/config/store.ts";
import { registerWeatherRoutes } from "../src/http/routes/weather.ts";
import { LiveData } from "../src/live.ts";
import { WeatherData } from "../src/weather.ts";
import { WeatherRecorder } from "../src/weatherRecorder.ts";
import { importResult, silentLogger, startTestApp, type TestApp } from "./appHelpers.ts";
import { memoryConfig } from "./memoryDatabase.ts";

const Z = "Europe/Berlin";
const NOW = DateTime.fromISO("2024-06-21T12:20:00", { zone: Z });
const source = { type: "local", directory: "/d" };
const location = { latitude: 51.3397, longitude: 9.4789 };
const plant = { peakPower: 10, ...location, tilt: 30, azimuth: -45 };

/** Stands in for Open-Meteo. */
class Service {
  requests: URL[] = [];
  status = 200;
  /** W/m² on the modules for the hour that ends at `time`. */
  irradiance: (time: DateTime, azimuth: string | null) => number | null = () => 500;
  private server!: Server;
  urls = { forecast: "", archive: "" };

  async start() {
    this.server = createServer((req, res) => {
      const url = new URL(req.url!, "http://x");
      this.requests.push(url);
      res.writeHead(this.status, { "content-type": "application/json" });
      res.end(
        JSON.stringify(this.status === 200 ? this.answer(url) : { error: true, reason: "Limit exceeded" }),
      );
    });
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    this.urls = { forecast: `${base}/forecast`, archive: `${base}/archive` };
  }
  private answer(url: URL) {
    const day = (key: string) => DateTime.fromISO(url.searchParams.get(key)!, { zone: "utc" });
    const times: DateTime[] = [];
    for (let t = day("start_date"); t < day("end_date").plus({ days: 1 }); t = t.plus({ hours: 1 }))
      times.push(t);
    const values: Record<string, (t: DateTime) => number | null> = {
      cloud_cover: (t) => t.hour,
      direct_radiation: (t) => t.hour * 10,
      diffuse_radiation: () => 5,
      global_tilted_irradiance: (t) => this.irradiance(t, url.searchParams.get("azimuth")),
    };
    const columns = url.searchParams
      .get("hourly")!
      .split(",")
      .map((f) => [f, times.map(values[f]!)]);
    return { hourly: { time: times.map((t) => t.toSeconds()), ...Object.fromEntries(columns) } };
  }
  async stop() {
    this.server.closeAllConnections();
    await new Promise((r) => this.server.close(r));
  }
}

const service = new Service();
let weather: WeatherData;
beforeEach(async () => {
  Object.assign(service, { requests: [], status: 200, irradiance: () => 500 });
  await service.start();
  weather = new WeatherData(service.urls, () => NOW.toMillis());
});
afterEach(() => service.stop());

describe("settings", () => {
  const build = (extra: object, existing?: ReturnType<typeof buildInstallation>) =>
    buildInstallation({ name: "Dach", source, ...extra }, existing, [], "1");
  const fieldsOf = (extra: object) => {
    try {
      build(extra);
    } catch (err) {
      return Object.keys((err as ValidationError).fields).sort();
    }
    return [];
  };

  test("a location is enough", () => {
    expect(build({ plant: location }).plant).toEqual(location);
    expect(fieldsOf({ plant: { longitude: 9 } })).toEqual(["plant.latitude"]);
  });

  test("names of the stored weather", () => {
    const named = build({ weather: { measurement: " wetter ", system: "" } });
    expect(named.weather).toEqual({ measurement: "wetter" });
    expect(build({}, named).weather).toEqual({ measurement: "wetter" });
    expect(build({ weather: { measurement: "" } }, named)).not.toHaveProperty("weather");
    expect(fieldsOf({ weather: { measurement: "solarlog_min" } })).toEqual(["weather.measurement"]);
    expect(fieldsOf({ weather: { system: "a\nb" } })).toEqual(["weather.system"]);
  });

  test.each([6, 7])("a config of version %i is upgraded", async (version) => {
    const dir = mkdtempSync(join(tmpdir(), "sl-weather-"));
    const installation = { id: "1", name: "Dach", enabled: true, intervalSeconds: 600, source, plant };
    writeFileSync(
      join(dir, "config.json"),
      JSON.stringify({ version, databases: [], installations: [installation], notifications: {} }),
    );
    expect((await ConfigStore.load(dir)).installations).toEqual([installation]);
    expect(existsSync(join(dir, `config.v${version}.json`))).toBe(true);
  });
});

describe("recorder", () => {
  const a = () => memoryConfig("A");
  async function setup(installations: object[], databases = [a()]) {
    const store = await ConfigStore.create(mkdtempSync(join(tmpdir(), "sl-weather-")), {
      databases: databases.map((d) => d.config),
    });
    for (const i of installations) await store.createInstallation({ name: "Dach", source, ...i });
    const recorder = new WeatherRecorder({ store, weather, logger: silentLogger, now: () => NOW });
    return { store, recorder, points: databases.map((d) => () => [...d.db.points.values()]), databases };
  }

  test("points of open-meteo-exporter for the last 90 days, nothing from the future", async () => {
    const { recorder, points } = await setup([
      { plant: location, weather: { measurement: "wetter", system: "dach-alt" } },
    ]);
    await recorder.run();
    const written = points[0]!();
    expect(written[0]!.time).toBe("2024-03-23T00:00:00Z");
    expect(written.at(-1)).toEqual({
      measurement: "wetter",
      tags: { system: "dach-alt" },
      time: "2024-06-21T10:00:00Z",
      fields: {
        cloud_cover: { type: "int", value: 10 },
        direct_radiation: { type: "float", value: 100 },
        diffuse_radiation: { type: "float", value: 5 },
      },
    });
    expect(service.requests).toHaveLength(1);
    expect(service.requests[0]!.searchParams.get("latitude")).toBe("51.34");
  });

  test("afterwards only the last days, until a write fails", async () => {
    const { recorder, points, databases, store } = await setup([{ plant: location }], [a(), a()]);
    await recorder.run();
    const id = store.installations[0]!.id;
    expect(points[0]!()[0]).toMatchObject({ measurement: "open_meteo", tags: { system: "Dach" } });
    const counts: number[] = [];
    databases[0]!.db.beforeWrite = (p) => void counts.push(p.length);
    await recorder.run();
    databases[0]!.db.beforeWrite = () => {
      throw new Error("voll");
    };
    await recorder.run();
    expect(recorder.error(id)).toBe("A: voll");
    expect(databases[1]!.db.writes).toBe(3);
    databases[0]!.db.beforeWrite = (p) => void counts.push(p.length);
    await recorder.run();
    expect(counts).toEqual([24 + 11, 90 * 24 + 11]);
    expect(recorder.error(id)).toBeNull();
  });

  test("a new location is recorded at once", async () => {
    const { recorder, store, points } = await setup([{}]);
    recorder.start();
    await store.updateInstallation(store.installations[0]!.id, { plant: location });
    await recorder.run();
    expect(points[0]!().length).toBeGreaterThan(0);
    await recorder.stop();
  });

  test("no request without a location or for a disabled installation", async () => {
    const { recorder } = await setup([{}, { name: "Aus", enabled: false, plant: location }]);
    await recorder.run();
    expect(service.requests).toHaveLength(0);
  });
});

describe("API", () => {
  let t: TestApp;
  beforeEach(async () => {
    const live = new LiveData(Z, 60_000, () => NOW);
    t = await startTestApp(
      async () => importResult(),
      (app, store) =>
        registerWeatherRoutes(app, { store, live, weather, recorder: { error: () => "A: voll" } }),
    );
  });
  afterEach(() => t.close());
  const add = async (p?: object) =>
    (await t.store.createInstallation({ name: "Dach", enabled: false, source, plant: p })).id;
  const get = (id: string, path: string) => t.api({ url: `/api/installations/${id}/${path}` });

  test("weather of a local day", async () => {
    const { weather: w } = (await get(await add(location), "weather?date=2024-06-20")).json();
    expect(w.hours).toHaveLength(24);
    expect(w.hours[0]).toEqual({
      time: "2024-06-19T22:00:00.000Z",
      cloudCover: 22,
      directRadiation: 220,
      diffuseRadiation: 5,
    });
    expect(w.storeError).toBe("A: voll");
    expect(service.requests[0]!.pathname).toBe("/forecast");
  });

  test("days long ago come from the archive", async () => {
    await get(await add(location), "weather?date=2022-06-20");
    expect(service.requests[0]!.pathname).toBe("/archive");
  });

  test("forecast of today and tomorrow", async () => {
    // Sun from 10 to 12 o'clock local time today, tomorrow one hour less
    service.irradiance = (time) => {
      const local = time.setZone(Z);
      return local.hour === 12 || (local.hour === 11 && local.day === 21) ? 500 : 0;
    };
    const { forecast } = (await get(await add(plant), "forecast")).json();
    expect(forecast.days).toEqual([
      { date: "2024-06-21", energy: 8000 },
      { date: "2024-06-22", energy: 4000 },
    ]);
    expect(Object.fromEntries(service.requests[0]!.searchParams)).toMatchObject({
      tilt: "30",
      azimuth: "-45",
    });
    const power = new Map(forecast.power);
    expect(power.get("2024-06-21T09:00:00.000Z")).toBe(4000); // 11:00
    expect(power.get("2024-06-21T08:00:00.000Z")).toBe(2000);
    expect(power.has("2024-06-21T11:00:00.000Z")).toBe(false);
  });

  test("forecast over several roofs", async () => {
    // The east roof has sun until 12 o'clock local time, the west roof half of it from then on.
    service.irradiance = (time, azimuth) => {
      const { hour, day } = time.setZone(Z);
      if (azimuth === "-90") return hour === 12 ? 500 : 0;
      if (day === 22 && hour === 9) return null;
      return hour === 12 || hour === 13 ? 250 : 0;
    };
    const roofs = [
      { peakPower: 6, tilt: 30, azimuth: -90 },
      { peakPower: 4, tilt: 20, azimuth: 90 },
    ];
    const { forecast } = (await get(await add({ ...location, roofs }), "forecast")).json();
    expect(forecast.days).toEqual([
      { date: "2024-06-21", energy: expect.closeTo(2400 + 800 + 800) as number },
      { date: "2024-06-22", energy: null },
    ]);
    const power = new Map(forecast.power);
    expect(power.get("2024-06-21T09:30:00.000Z")).toBe(3200);
    expect(power.get("2024-06-21T10:30:00.000Z")).toBe(800);
  });

  test("missing hours are no forecast", async () => {
    service.irradiance = (time) => (time.day === 22 && time.hour === 12 ? null : 500);
    const { forecast } = (await get(await add(plant), "forecast")).json();
    expect(forecast.days.map((d: { energy: number }) => d.energy)).toEqual([96_000, null]);
  });

  test("nothing without a location, and no forecast without the angles", async () => {
    const id = await add();
    expect((await get(id, "weather")).json()).toEqual({ weather: null });
    await t.store.updateInstallation(id, { plant: { ...location, peakPower: 10 } });
    expect((await get(id, "forecast")).json()).toEqual({ forecast: null });
    expect(service.requests).toHaveLength(0);
  });

  test("errors", async () => {
    const id = await add(plant);
    expect((await get(id, "weather?date=x")).statusCode).toBe(400);
    expect((await get("x", "weather")).statusCode).toBe(404);
    service.status = 429;
    const answer = await get(id, "weather");
    expect(answer.statusCode).toBe(502);
    expect(answer.json().error).toContain("meldet: Limit exceeded");
  });
});
