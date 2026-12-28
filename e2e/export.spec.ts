import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

const year = (period: string) => ({
  period,
  energy: 1000,
  days: 365,
  calendarDays: 365,
  state: "complete",
});

function withYears(api: FakeApi) {
  const inst = api.addInstallation({ name: "Dach" });
  api.history[inst.id] = { months: [], years: [year("2024"), year("2025")] };
  return inst;
}

test("a reader downloads the daily values of a year", async ({ page }) => {
  const api = new FakeApi();
  api.user = { name: "oma", role: "read" };
  const inst = withYears(api);
  await api.install(page);
  let query = "";
  api.on(`GET /api/installations/${inst.id}/export`, async (route) => {
    query = new URL(route.request().url()).search;
    await route.fulfill({
      contentType: "text/csv; charset=utf-8",
      headers: { "content-disposition": "attachment; filename*=UTF-8''Dach%20alt-Tageswerte-2025.csv" },
      body: "\uFEFFDatum;Ertrag (kWh)\r\n",
    });
  });
  await page.goto(`/installations/${inst.id}`);
  const section = page.getByRole("region", { name: "Erträge exportieren" });
  await section.getByLabel("Werte").selectOption("Tageswerte");
  await section.getByLabel("Zeitraum").selectOption("2025");
  const saved = page.waitForEvent("download");
  await section.getByRole("button", { name: "CSV herunterladen" }).click();
  const file = await saved;
  expect(file.suggestedFilename()).toBe("Dach alt-Tageswerte-2025.csv");
  expect(await readFile(await file.path(), "utf8")).toBe("\uFEFFDatum;Ertrag (kWh)\r\n");
  expect(query).toBe("?period=day&year=2025");
});

test("a failed export shows the message and saves nothing", async ({ page }) => {
  const api = new FakeApi();
  const inst = withYears(api);
  await api.install(page);
  api.on(`GET /api/installations/${inst.id}/export`, async (route) => {
    await route.fulfill({ status: 502, json: { error: "Datenbankabfrage fehlgeschlagen" } });
  });
  let downloads = 0;
  page.on("download", () => downloads++);
  await page.goto(`/installations/${inst.id}`);
  const section = page.getByRole("region", { name: "Erträge exportieren" });
  await section.getByRole("button", { name: "CSV herunterladen" }).click();
  await expect(section.getByRole("alert")).toHaveText("Datenbankabfrage fehlgeschlagen");
  expect(downloads).toBe(0);
});

test("without yields there is nothing to download", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Neu" });
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  const section = page.getByRole("region", { name: "Erträge exportieren" });
  await expect(section.getByText("Noch keine Daten")).toBeVisible();
  await expect(section.getByRole("button")).toHaveCount(0);
});
