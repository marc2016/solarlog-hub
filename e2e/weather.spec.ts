import { expect, test, type Page } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

const NOW = new Date("2024-06-20T14:00:00+02:00");
const at = (hour: number) => `2024-06-20T${String(hour).padStart(2, "0")}:00:00.000Z`;
const site = { peakPower: 10, latitude: 51.34, longitude: 9.48, tilt: 30, azimuth: 0 };

async function open(page: Page, plant: Record<string, unknown>, prepare: (api: FakeApi, id: string) => void) {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Hausdach", plant });
  api.weather[inst.id] = {
    date: "2024-06-20",
    hours: Array.from({ length: 22 }, (_, h) => ({
      time: at(h),
      cloudCover: 80,
      directRadiation: h > 4 && h < 19 ? 100 : 0,
      diffuseRadiation: h > 4 && h < 19 ? 50 : 0,
    })),
    storeError: null,
  };
  api.forecast[inst.id] = {
    days: [
      { date: "2024-06-20", energy: 23_400 },
      { date: "2024-06-21", energy: null },
    ],
    power: [
      [at(9), 3000],
      [at(10), 4000],
    ],
  };
  prepare(api, inst.id);
  await page.clock.setFixedTime(NOW);
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  return { api, id: inst.id };
}

test("weather and forecast next to the power curve", async ({ page }) => {
  await open(page, site, (api, id) => {
    api.power[`${id}|2024-06-20`] = {
      date: "2024-06-20",
      series: [{ inverter: "WR 1", group: "Süd", points: [[at(9), 2500]] }],
    };
  });
  const forecast = page.getByRole("region", { name: "Ertragsprognose" });
  await expect(forecast).toContainText("23,4 kWh");
  const section = page.getByRole("region", { name: "Leistung am 20.06.2024" });
  await expect(section).toContainText("2,1 kWh/m² am ganzen Tag");
  await expect(section).toContainText("tagsüber im Mittel 80 %");
  await section.getByText("Als Tabelle anzeigen", { exact: true }).click();
  await expect(section.getByRole("row", { name: "11:00" })).toContainText("2,50 kW3,00 kW");
  await section.getByRole("button", { name: "Wechselrichter" }).click();
  await expect(section.getByRole("columnheader", { name: "Prognose" })).toHaveCount(0);
  await section.getByText("Wetter als Tabelle anzeigen").click();
  await expect(section.getByRole("row", { name: "07:00" })).toContainText("80 %100 W/m²50 W/m²");
});

test("only the location: weather, but no forecast", async ({ page }) => {
  const { api, id } = await open(page, { latitude: 51.34, longitude: 9.48 }, () => {});
  await expect(page.getByRole("img", { name: "Bewölkung am 20.06.2024" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ertragsprognose" })).toHaveCount(0);
  expect(api.count("GET", `/api/installations/${id}/forecast`)).toBe(0);
});

test("without a location nothing is requested", async ({ page }) => {
  const { api, id } = await open(page, { peakPower: 10 }, () => {});
  await expect(page.getByText("Noch keine Daten für diesen Tag")).toBeVisible();
  expect(api.count("GET", `/api/installations/${id}/weather`)).toBe(0);
});

test("a failed service leaves the power curve", async ({ page }) => {
  await open(page, site, (api, id) => {
    for (const path of ["weather", "forecast"])
      api.on(`GET /api/installations/${id}/${path}`, (route) =>
        route.fulfill({ status: 502, json: { error: "api.open-meteo.com ist nicht erreichbar" } }),
      );
    api.power[`${id}|2024-06-20`] = {
      date: "2024-06-20",
      series: [{ inverter: "WR 1", group: "Süd", points: [[at(9), 2500]] }],
    };
  });
  await expect(page.getByText("Wetter nicht verfügbar: api.open-meteo.com")).toBeVisible();
  await expect(page.getByText("Prognose nicht verfügbar: api.open-meteo.com")).toBeVisible();
  await expect(page.getByRole("img", { name: "Leistungskurve am 20.06.2024" })).toBeVisible();
});

test("names of the stored weather in the form", async ({ page }) => {
  const { api, id } = await open(page, site, (a) =>
    Object.assign(a.installations[0]!, { weather: { measurement: "wetter" } }),
  );
  await page.goto(`/installations/${id}/edit`);
  await expect(page.getByLabel("Messung für das Wetter")).toHaveValue("wetter");
  await page.getByLabel("Kennung beim Wetter").fill("dach");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Änderungen gespeichert.")).toBeVisible();
  const put = api.calls.find((c) => c.method === "PUT")!;
  expect(put.body).toMatchObject({ weather: { measurement: "wetter", system: "dach" } });
});
