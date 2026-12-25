import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, test } from "vitest";
import { registerPlaceRoutes } from "../src/http/routes/places.ts";
import { Places } from "../src/places.ts";
import { importResult, startTestApp, type TestApp } from "./appHelpers.ts";

const hit = {
  display_name: "Hauptstraße 1, Köln",
  lat: "50.9381",
  lon: "6.9572",
  address: { "ISO3166-2-lvl4": "DE-NW" },
};
let requests: { url: URL; time: number }[];
let answer: { status: number; body: unknown };
let server: Server;
let t: TestApp;

beforeEach(async () => {
  requests = [];
  answer = { status: 200, body: [hit] };
  server = createServer((req, res) => {
    requests.push({ url: new URL(req.url!, "http://x"), time: performance.now() });
    res.writeHead(answer.status, { "content-type": "application/json" });
    res.end(JSON.stringify(answer.body));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  t = await startTestApp(
    async () => importResult(),
    (app) => registerPlaceRoutes(app, new Places({ url, pauseMs: 100 })),
  );
});
afterEach(async () => {
  await t.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});
const get = (url: string) => t.api({ method: "GET", url });

test("finds places with their state, and asks once", async () => {
  for (let i = 0; i < 2; i++) {
    const res = await get("/api/places?q=%20Hauptstra%C3%9Fe%201%20");
    expect(res.json()).toEqual({
      places: [{ name: "Hauptstraße 1, Köln", latitude: 50.9381, longitude: 6.9572, region: "DE-NW" }],
    });
  }
  expect(requests).toHaveLength(1);
  expect(requests[0]!.url.pathname).toBe("/search");
  expect(requests[0]!.url.searchParams.get("q")).toBe("Hauptstraße 1");
});

test("the state of a location; none on the sea", async () => {
  answer.body = hit;
  expect((await get("/api/places/region?latitude=50.93812&longitude=6.95719")).json()).toEqual({
    region: "DE-NW",
  });
  expect(requests[0]!.url.searchParams.get("lat")).toBe("50.938");
  answer.body = { error: "Unable to geocode" };
  expect((await get("/api/places/region?latitude=54&longitude=3")).json()).toEqual({ region: null });
});

test("requests go out one after the other", async () => {
  await Promise.all(["a", "b", "c"].map((q) => get(`/api/places?q=${q}`)));
  expect(requests).toHaveLength(3);
  // Timers may fire a little early.
  expect(requests[2]!.time - requests[0]!.time).toBeGreaterThan(180);
});

test("a failed service is named and does not block the next request", async () => {
  answer = { status: 503, body: {} };
  const res = await get("/api/places?q=x");
  expect(res.statusCode).toBe(502);
  expect(res.json().error).toContain("127.0.0.1");
  answer = { status: 200, body: [] };
  expect((await get("/api/places?q=y")).json()).toEqual({ places: [] });
});

test("rejects empty searches and invalid locations", async () => {
  expect((await get("/api/places?q=%20")).statusCode).toBe(400);
  expect((await get(`/api/places?q=${"x".repeat(201)}`)).statusCode).toBe(400);
  expect((await get("/api/places/region?latitude=91&longitude=0")).statusCode).toBe(400);
  expect((await get("/api/places/region")).statusCode).toBe(400);
  expect(requests).toHaveLength(0);
});

test("stores only the location", async () => {
  const created = await t.api({
    method: "POST",
    url: "/api/installations",
    payload: {
      name: "Dach",
      source: { type: "ftp", host: "h", username: "u", password: "geheim", directory: "/" },
      plant: { peakPower: 9.8, feedInTariff: 8.11, latitude: 50, longitude: 7, tilt: 30, azimuth: 0 },
    },
  });
  const { id } = created.json() as { id: string };
  const before = t.store.getInstallation(id)!;
  const put = (payload: object, target = id) =>
    t.api({ method: "PUT", url: `/api/installations/${target}/location`, payload });

  const res = await put({ latitude: 50.938123, longitude: 6.957123 });
  expect(res.statusCode).toBe(200);
  expect(res.body).not.toContain("geheim");
  const after = { ...before, plant: { ...before.plant, latitude: 50.938123, longitude: 6.957123 } };
  expect(t.store.getInstallation(id)).toEqual(after);

  const incomplete = await put({ latitude: 50 });
  expect(incomplete.statusCode).toBe(400);
  expect(incomplete.json().fields).toHaveProperty(["plant.longitude"]);
  expect((await put({ latitude: 95, longitude: 7 })).statusCode).toBe(400);
  expect((await put({ latitude: 50, longitude: 7 }, "x")).statusCode).toBe(404);
  expect(t.store.getInstallation(id)).toEqual(after);
});

test("the roofs of a plant stay when its location changes", async () => {
  const roofs = [
    { peakPower: 5, tilt: 30, azimuth: -90 },
    { peakPower: 4, tilt: 30, azimuth: 90 },
  ];
  const { id } = await t.store.createInstallation({
    name: "Dach",
    source: { type: "local", directory: "/d" },
    plant: { latitude: 50, longitude: 7, roofs },
  });
  const payload = { latitude: 51, longitude: 8 };
  const res = await t.api({ method: "PUT", url: `/api/installations/${id}/location`, payload });
  expect(res.statusCode).toBe(200);
  expect(t.store.getInstallation(id)!.plant).toEqual({ peakPower: 9, latitude: 51, longitude: 8, roofs });
});
