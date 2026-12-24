import { expect, type Locator, test } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

/** 2015 to 2026 with full months, except January 2026, the last one. */
function withHistory(api: FakeApi) {
  const inst = api.addInstallation({ name: "Schule" });
  const years = Array.from({ length: 12 }, (_, i) => 2015 + i);
  const months = years
    .flatMap((year) =>
      Array.from({ length: 12 }, (_, m) => {
        const calendarDays = new Date(year, m + 1, 0).getDate();
        const period = `${year}-${String(m + 1).padStart(2, "0")}`;
        return {
          period,
          energy: (year - 2000) * 100_000,
          days: calendarDays,
          calendarDays,
          state: "complete",
        };
      }),
    )
    .filter((m) => m.period <= "2026-01");
  Object.assign(months.at(-1)!, { days: 23, state: "partial" });
  api.history[inst.id] = {
    months,
    years: years.map((year) => ({
      period: String(year),
      energy: year === 2026 ? 2_600_000 : (year - 2000) * 1_200_000,
      days: year === 2026 ? 23 : 365,
      calendarDays: 365,
      state: year === 2026 ? "running" : "complete",
    })),
  };
  return inst;
}

/** Points at the middle of a group. */
async function hoverGroup(section: Locator, index: number) {
  await section.locator(".bars-group").nth(index).hover();
  return section.locator(".tooltip");
}

test("years, and one month of every year", async ({ page }) => {
  const api = new FakeApi();
  const inst = withHistory(api);
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  const section = page.getByRole("region", { name: "Jahre im Vergleich" });
  await expect(section.locator(".bars-group")).toHaveCount(12);
  await expect(section.locator(".bars-group .hatched")).toHaveCount(1);
  await expect(await hoverGroup(section, 10)).toHaveText("202530,0 MWh");
  await expect(await hoverGroup(section, 11)).toContainText("läuft noch, 23 von 365 Tagen");

  await section.getByLabel("Zeitraum").selectOption("Juni");
  await expect(await hoverGroup(section, 10)).toHaveText("Juni 20252.500 kWh");
  await expect(await hoverGroup(section, 11)).toHaveText("Juni 2026–");
  await expect(section.getByText("Schraffiert")).toHaveCount(0);
  await section.getByText("Als Tabelle anzeigen").click();
  await expect(section.getByRole("row", { name: "2026 – keine" })).toBeVisible();
});

test("months of the selected years", async ({ page }) => {
  const api = new FakeApi();
  const inst = withHistory(api);
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  const section = page.getByRole("region", { name: "Monate im Vergleich" });
  await expect(section.getByRole("img", { name: "Monatserträge 2024, 2025, 2026" })).toBeVisible();
  const january = await hoverGroup(section, 0);
  await expect(january).toContainText("2025");
  await expect(january).toContainText("2.600 kWh2026, 23 von 31 Tagen");

  const year = (name: string) => section.getByRole("button", { name });
  const color = (name: string) => year(name).locator("i").getAttribute("style");
  const before = await color("2026");
  await year("2024").click();
  await year("2015").click();
  await year("2016").click();
  await year("2017").click();
  expect(await color("2026")).toBe(before);
  await expect(
    section.getByRole("img", { name: "Monatserträge 2015, 2016, 2017, 2025, 2026" }),
  ).toBeVisible();
  await expect(year("2018")).toBeDisabled(); // five are shown
});

test("no yields yet, and a failed query", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Neu" });
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  const section = page.getByRole("region", { name: "Monate im Vergleich" });
  await expect(section.getByText("Noch keine Daten")).toBeVisible();
  api.on(`GET /api/installations/${inst.id}/history`, async (route) => {
    await route.fulfill({ status: 502, json: { error: "Datenbankabfrage fehlgeschlagen" } });
  });
  await page.reload();
  await expect(section.getByText("Datenbankabfrage fehlgeschlagen")).toBeVisible();
});

test("phone width: twelve years and five years per month fit", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const api = new FakeApi();
  const inst = withHistory(api);
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  const section = page.getByRole("region", { name: "Monate im Vergleich" });
  await section.getByRole("button", { name: "2023" }).click();
  await section.getByRole("button", { name: "2022" }).click();
  for (const index of [0, 5, 6, 11]) {
    const box = (await (await hoverGroup(section, index)).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
  }
  const plot = (await section.locator(".bars-plot").boundingBox())!;
  const labels = (await section.locator(".year-toggles").boundingBox())!;
  expect(plot.x + plot.width).toBeLessThanOrEqual(labels.x + labels.width + 0.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.screenshot({ path: "test-results/history-360.png", fullPage: true });
});
