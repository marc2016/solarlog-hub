import { expect, test, type Page } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

const NRW = "www.wms.nrw.de";
const place = { name: "Hauptstraße 1, Köln", latitude: 50.9381, longitude: 6.9572, region: "DE-NW" };

async function open(page: Page, plant: Record<string, unknown>, prepare: (api: FakeApi) => void = () => {}) {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Hausdach", plant });
  prepare(api);
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  const section = page.getByRole("region", { name: "Standort" });
  const map = section.getByRole("group", { name: "Karte", exact: true });
  const saved = () => api.calls.filter((c) => c.method === "PUT");
  return { api, inst, section, map, saved };
}
const located = { peakPower: 10, latitude: 50.9381, longitude: 6.9572 };
const tilesOf = (api: FakeApi, host: string) => api.tiles.filter((t) => t.host === host);

test("shows the roof in the images of the state", async ({ page }) => {
  const { api, section, map } = await open(page, located);
  await expect(map).toContainText("Geobasis NRW");
  await expect(map).toContainText("OpenStreetMap");
  await expect(map.locator(".map-pin")).toBeInViewport();
  await expect.poll(() => tilesOf(api, NRW).length).toBeGreaterThan(0);
  const params = tilesOf(api, NRW)[0]!.searchParams;
  expect(params.get("layers")).toBe("nw_dop_rgb");
  expect(params.get("crs")).toBe("EPSG:3857");

  await section.getByRole("button", { name: "Karte" }).click();
  await expect(map).not.toContainText("Geobasis NRW");
});

test("search, refine with a click and take over", async ({ page }) => {
  const { api, section, map, saved } = await open(page, { peakPower: 10 }, (a) => (a.places = [place]));
  await expect(section.getByRole("button", { name: "Standort übernehmen" })).toBeDisabled();
  await section.getByLabel("Adresse oder Ort").fill("Hauptstr. 1");
  expect(api.count("GET", "/api/places")).toBe(0);
  await section.getByLabel("Adresse oder Ort").press("Enter");
  await section.getByRole("button", { name: place.name }).click();
  await expect(section).toContainText("Gewählt: 50,9381° N, 6,9572° O");
  await expect(map).toContainText("Geobasis NRW");
  expect(api.count("GET", "/api/places/region")).toBe(0);

  await map.click({ position: { x: 100, y: 100 } });
  await expect(section).not.toContainText("Gewählt: 50,9381° N, 6,9572° O");
  expect(saved()).toHaveLength(0);
  await section.getByRole("button", { name: "Standort übernehmen" }).click();
  await expect(section.getByRole("button", { name: "Standort ändern" })).toBeVisible();
  expect(saved()).toHaveLength(1);
  const body = saved()[0]!.body as { latitude: number; longitude: number };
  // North-west of the centre, but still at the house.
  expect(body.latitude - place.latitude).toBeGreaterThan(0);
  expect(body.latitude - place.latitude).toBeLessThan(0.001);
  expect(place.longitude - body.longitude).toBeGreaterThan(0);
  await expect.poll(() => api.count("GET", "/api/installations/id-1/weather")).toBeGreaterThan(0);
});

test("a click counts only while changing, and can be discarded", async ({ page }) => {
  const { section, map, saved } = await open(page, located);
  await map.click({ position: { x: 100, y: 100 } });
  await expect(section).not.toContainText("Gewählt");
  await section.getByRole("button", { name: "Standort ändern" }).click();
  // Without the styles of Leaflet the images would cover the controls around the map.
  await expect(map).toHaveCSS("overflow", "hidden");
  await map.click({ position: { x: 100, y: 100 } });
  await expect(section).toContainText("Gewählt");
  await section.getByRole("button", { name: "Abbrechen" }).click();
  await expect(section).not.toContainText("Gewählt");
  await expect(section.getByRole("button", { name: "Standort ändern" })).toBeVisible();
  expect(saved()).toHaveLength(0);
});

test("no image: abroad, and when the service fails", async ({ page }) => {
  const { section, map, api } = await open(page, located, (a) => (a.region = "AT-9"));
  await expect(section).toContainText("Für diesen Ort gibt es kein freies Luftbild.");
  await expect(map).toContainText("OpenStreetMap");
  api.region = "DE-NW";
  api.brokenTiles.add(NRW);
  await page.reload();
  await expect(section).toContainText(`Luftbild nicht verfügbar: ${NRW} liefert gerade keine Bilder`);
});

test("search without hits and with a failed service", async ({ page }) => {
  const { api, section } = await open(page, {});
  await section.getByLabel("Adresse oder Ort").fill("xyz");
  await section.getByRole("button", { name: "Suchen" }).click();
  await expect(section).toContainText("Nichts gefunden.");
  api.on("GET /api/places", (route) =>
    route.fulfill({ status: 502, json: { error: "nominatim.openstreetmap.org ist nicht erreichbar" } }),
  );
  await section.getByRole("button", { name: "Suchen" }).click();
  await expect(section).toContainText(
    "Suche nicht möglich: nominatim.openstreetmap.org ist nicht erreichbar",
  );
});

test("a reader only looks", async ({ page }) => {
  const reader = (a: FakeApi) => (a.user = { name: "anna", role: "read" });
  const { section, map, inst, api } = await open(page, located, reader);
  await expect(map).toBeVisible();
  await expect(section.getByRole("button", { name: "Standort ändern" })).toHaveCount(0);
  await expect(section.getByLabel("Adresse oder Ort")).toHaveCount(0);
  api.installations[0]!.plant = {};
  await page.goto(`/installations/${inst.id}`);
  await expect(page.getByRole("heading", { name: "Aktuell" })).toBeVisible();
  await expect(section).toHaveCount(0);
});

test("fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const { section } = await open(page, located);
  await section.getByRole("button", { name: "Standort ändern" }).click();
  await expect(section.getByRole("button", { name: "Standort übernehmen" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
