import { expect, test, type Page } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

const location = { latitude: 51.34, longitude: 9.48 };
const roofs = [
  { peakPower: 5.1, tilt: 30, azimuth: -90 },
  { peakPower: 4.2, tilt: 20, azimuth: 90 },
];

async function openForm(page: Page, plant: Record<string, unknown> | undefined) {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Hausdach", plant });
  await api.install(page);
  await page.goto(`/installations/${inst.id}/edit`);
  return { api, id: inst.id };
}
const sentPlant = (api: FakeApi) =>
  (api.calls.findLast((c) => c.method === "PUT")!.body as { plant: Record<string, unknown> }).plant;

test("add a roof: the stored values become the first one", async ({ page }) => {
  const { api } = await openForm(page, { ...location, peakPower: 5.1, tilt: 30, azimuth: -90 });
  await expect(page.getByLabel("Anlagenleistung")).toHaveValue("5,1");
  await page.getByRole("button", { name: "Weitere Dachfläche hinzufügen" }).click();
  const first = page.getByRole("group", { name: "Dachfläche 1" });
  const second = page.getByRole("group", { name: "Dachfläche 2" });
  await expect(first.getByLabel("Leistung")).toHaveValue("5,1");
  await expect(first.getByLabel("Ausrichtung")).toHaveValue("-90");
  await second.getByLabel("Leistung").fill("4,2");
  await second.getByLabel("Neigung").fill("20");
  await second.getByLabel("Ausrichtung").fill("90");
  await expect(page.getByText("Anlagenleistung zusammen: 9,3 kWp")).toBeVisible();
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Änderungen gespeichert.")).toBeVisible();
  expect(sentPlant(api)).toMatchObject({
    roofs: [
      { peakPower: "5,1", tilt: "30", azimuth: "-90" },
      { peakPower: "4,2", tilt: "20", azimuth: "90" },
    ],
  });
  expect(sentPlant(api)).not.toHaveProperty("tilt");
});

test("remove a roof: the other one is that of the plant", async ({ page }) => {
  const { api } = await openForm(page, { ...location, peakPower: 9.3, roofs });
  await page.getByRole("button", { name: "Dachfläche 1 entfernen" }).click();
  await expect(page.getByRole("group", { name: /Dachfläche/ })).toHaveCount(0);
  await expect(page.getByLabel("Anlagenleistung")).toHaveValue("4,2");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Änderungen gespeichert.")).toBeVisible();
  expect(sentPlant(api)).toMatchObject({ peakPower: "4,2", tilt: "20", azimuth: "90" });
  expect(sentPlant(api)).not.toHaveProperty("roofs");
});

test("errors open the section, name the roof and go with it", async ({ page }) => {
  const { api, id } = await openForm(page, undefined);
  api.on(`PUT /api/installations/${id}`, (route) =>
    route.fulfill({
      status: 400,
      json: {
        error: "Ungültige Eingaben",
        fields: { "plant.roofs.1.tilt": "Wird für jede Dachfläche gebraucht" },
      },
    }),
  );
  const summary = page.getByText("Vergütung und Anlagendaten (optional)");
  await summary.click();
  await page.getByRole("button", { name: "Weitere Dachfläche hinzufügen" }).click();
  await summary.click();
  await expect(page.getByLabel("Einspeisevergütung")).toBeHidden();
  await page.getByRole("button", { name: "Speichern" }).click();
  const second = page.getByRole("group", { name: "Dachfläche 2" });
  await expect(second.getByRole("alert")).toHaveText("Wird für jede Dachfläche gebraucht");
  await page.getByRole("button", { name: "Dachfläche 2 entfernen" }).click();
  await expect(page.getByText("Wird für jede Dachfläche gebraucht")).toHaveCount(0);
  await expect(page.getByLabel("Anlagenleistung")).toBeVisible();
});

test("forecast for a plant with several roofs", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Hausdach", plant: { ...location, peakPower: 9.3, roofs } });
  api.forecast[inst.id] = { days: [{ date: "2024-06-20", energy: 23_400 }], power: [] };
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  await expect(page.getByRole("region", { name: "Ertragsprognose" })).toContainText("23,4 kWh");
});
