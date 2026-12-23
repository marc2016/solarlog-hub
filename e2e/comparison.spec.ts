import { expect, test } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

const days = ["2024-06-19", "2024-06-20"];

test("own plant next to the expected yield and a neighbour", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Hausdach", plant: { peakPower: 9.8 } });
  api.comparison[inst.id] = {
    days,
    plants: [
      { id: inst.id, name: "Hausdach", observed: false, values: [4.1, 5.25] },
      { id: "x", name: "Nachbar", observed: true, values: [null, 4.9] },
    ],
    expected: [4.5, 5.5],
    share: 0.935,
    normal: 4.62,
    errors: ["pvgis.example meldet: overloaded"],
  };
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  const section = page.getByRole("region", { name: "Vergleich je kWp" });
  await expect(section).toContainText("94 %");
  await expect(section).toContainText("4,62 kWh/kWp");
  await expect(section).toContainText("Vergleichswerte fehlen: pvgis.example meldet: overloaded");
  await section.getByText("Als Tabelle anzeigen").click();
  await expect(section.getByRole("row").nth(1)).toContainText("19.06.20244,10 kWh/kWp4,50 kWh/kWp–");
  await expect(section.getByRole("columnheader", { name: "Nachbar" })).toBeVisible();
});

test("no comparison without the installed power", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Hausdach" });
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  await expect(page.getByRole("heading", { name: "Tagesertrag der letzten 30 Tage" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Vergleich je kWp" })).toHaveCount(0);
  expect(api.count("GET", `/api/installations/${inst.id}/comparison`)).toBe(0);
});
