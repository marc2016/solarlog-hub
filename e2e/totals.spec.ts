import { expect, type Page, test } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

const NOW = "2026-06-21T11:31:00Z";

/** Two own plants and an observed one, with sums of today. */
async function setup(page: Page, totals: Record<string, unknown> = {}): Promise<FakeApi> {
  await page.clock.install({ time: new Date(NOW) });
  const api = new FakeApi();
  for (const name of ["Hausdach", "Scheune"]) {
    const { id } = api.addInstallation({ name });
    Object.assign(api.live[id] as object, { dataTime: "2026-06-21T11:30:00Z", lastRecordAt: NOW });
  }
  api.addInstallation({ name: "Nachbar", observed: true });
  Object.assign(api.totals, {
    installations: 2,
    power: 5000,
    energy: { today: 22_000, month: 1_234_000, year: 12_345_000 },
    revenue: { today: 1.78, month: 100.08, year: 1001.18, installations: 2, estimated: false },
    ...totals,
  });
  await api.install(page);
  await page.goto("/");
  return api;
}
const card = (page: Page) => page.getByRole("region", { name: "Alle Anlagen zusammen" });

test("shows the sums of all own plants", async ({ page }) => {
  await setup(page);
  for (const text of [
    "5,00 kW",
    "22,0 kWh",
    "1.234 kWh",
    "12,3 MWh",
    "1,78 € Erlös",
    "100,08 € Erlös",
    "1.001,18 € Erlös",
  ])
    await expect(card(page).getByText(text, { exact: true })).toBeVisible();
  await expect(card(page).locator(".totals-note")).toHaveCount(0);
});

test("says what the sums lack", async ({ page }) => {
  await setup(page, {
    installations: 4,
    revenue: { today: 1, month: 2, year: 3, installations: 1, estimated: true },
    withoutToday: ["Scheune"],
    failed: [{ name: "Werkstatt", error: "timeout" }],
  });
  await expect(card(page).getByText("Heute noch ohne Werte: Scheune.")).toBeVisible();
  await expect(
    card(page).getByText("Nicht enthalten, weil die Abfrage fehlschlug: Werkstatt."),
  ).toBeVisible();
  await expect(card(page).getByText(/^Erlös aus 1 von 4 Anlagen/)).toBeVisible();
  await expect(card(page).getByText(/^Erlös geschätzt/)).toBeVisible();
});

test("at night there is no power, and no revenue without a tariff", async ({ page }) => {
  await setup(page, {
    power: 0,
    energy: { today: 0, month: 1000, year: 2000 },
    revenue: null,
    withoutToday: ["Hausdach", "Scheune"],
  });
  await expect(card(page).getByText("Heute gibt es noch keine Werte.")).toBeVisible();
  await expect(card(page).getByText("–", { exact: true })).toHaveCount(2);
  await expect(card(page).getByText("€")).toHaveCount(0);
});

test("one own plant has no sums", async ({ page }) => {
  const api = new FakeApi();
  api.addInstallation({ name: "Hausdach" });
  api.addInstallation({ name: "Nachbar", observed: true });
  await api.install(page);
  await page.goto("/");
  await expect(page.getByTestId("inst-Hausdach")).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  expect(api.count("GET", "/api/totals")).toBe(0);
});

test("the sums are only reloaded for new data", async ({ page }) => {
  const api = await setup(page);
  await expect(card(page).getByText("5,00 kW")).toBeVisible();
  const loads = () => api.count("GET", "/api/totals");
  const refreshes = () => api.count("GET", "/api/status");
  const [first, refreshed] = [loads(), refreshes()];

  await page.clock.runFor(31_000);
  await expect.poll(refreshes).toBeGreaterThan(refreshed);
  expect(loads()).toBe(first);

  api.totals.power = 6000;
  Object.assign(api.live["id-2"] as object, { lastRecordAt: "2026-06-21T11:35:00Z" });
  await page.clock.runFor(30_000);
  await expect(card(page).getByText("6,00 kW")).toBeVisible();
  expect(loads()).toBe(first + 1);
});

test("a failed query leaves the plants", async ({ page }) => {
  const api = new FakeApi();
  api.addInstallation({ name: "Hausdach" });
  api.addInstallation({ name: "Scheune" });
  api.on("GET /api/totals", (route) =>
    route.fulfill({ status: 502, json: { error: "Datenbankabfrage fehlgeschlagen: timeout" } }),
  );
  await api.install(page);
  await page.goto("/");
  await expect(
    card(page).getByText("Summen nicht verfügbar: Datenbankabfrage fehlgeschlagen: timeout"),
  ).toBeVisible();
  await expect(page.getByTestId("inst-Scheune")).toBeVisible();
});

test("the sums fit on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await setup(page);
  await expect(card(page).getByText("12,3 MWh")).toBeVisible();
  const cut = await page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll(".stat")].map(
      (e) => e.scrollWidth - e.clientWidth,
    ),
  );
  expect(cut.every((c) => c === 0)).toBe(true);
});
