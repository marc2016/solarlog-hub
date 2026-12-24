import { expect, test } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

const month = (name: string, days: number, extra: Record<string, number> = {}) => ({
  month: name,
  days,
  recorded: days - (extra.missing ?? 0) - (extra.yieldOnly ?? 0),
  interrupted: 0,
  yieldOnly: 0,
  missing: 0,
  ...extra,
});

const COVERAGE = {
  firstRecord: "2024-04-01T05:10:00Z",
  lastRecord: "2024-07-31T18:55:00Z",
  firstYield: "2024-03-01",
  since: "2024-03-01",
  total: { days: 153, recorded: 88, interrupted: 1, yieldOnly: 31, missing: 34 },
  months: [
    month("2024-03", 31, { yieldOnly: 31 }),
    month("2024-04", 30),
    month("2024-05", 31, { missing: 3, interrupted: 1 }),
    month("2024-06", 30),
    month("2024-07", 31, { missing: 31 }),
  ],
  gaps: [
    { from: "2024-07-01", to: "2024-07-31", days: 31, kind: "missing" },
    { from: "2024-05-02", to: "2024-05-04", days: 3, kind: "missing" },
    { from: "2024-03-01", to: "2024-03-31", days: 31, kind: "yieldOnly" },
  ],
  interruptions: [{ from: "2024-05-20T09:00:00Z", to: "2024-05-20T12:00:00Z" }],
};

test("first record, months and gaps of an installation", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Hausdach" });
  api.coverage[inst.id] = COVERAGE;
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  const section = page.getByRole("region", { name: "Datenbestand" });
  await expect(section).toContainText("01.03.2024");
  await expect(section).toContainText("Minutenwerte ab 01.04.2024");
  await expect(section).toContainText("77,7 %");
  await expect(section).toContainText("in 2 Lücken");
  await expect(section.getByTitle("Mai 2024: 3 Tage ohne Daten, 1 Tag mit Unterbrechung")).toContainText("4");
  await expect(section.getByTitle("April 2024: vollständig")).toBeVisible();
  await expect(section.getByRole("row", { name: "02.05.2024 – 04.05.2024" })).toContainText("3 Tage");
  await section.getByText("Unterbrechungen tagsüber").click();
  await expect(section).toContainText("etwa 11:00 – 14:00 Uhr");
});

test("complete data and no data", async ({ page }) => {
  const api = new FakeApi();
  const full = api.addInstallation({ name: "Hausdach" });
  const empty = api.addInstallation({ name: "Scheune" });
  api.coverage[full.id] = {
    ...COVERAGE,
    firstYield: null,
    since: "2024-04-01",
    total: { days: 30, recorded: 30, interrupted: 0, yieldOnly: 0, missing: 0 },
    months: [month("2024-04", 30)],
    gaps: [],
    interruptions: [],
  };
  await api.install(page);
  await page.goto(`/installations/${full.id}`);
  const section = page.getByRole("region", { name: "Datenbestand" });
  await expect(section).toContainText("Es gibt keine Lücken.");
  await expect(section).toContainText("100 %");
  await page.goto(`/installations/${empty.id}`);
  await expect(section).toContainText("Noch keine Daten");
});

test("all installations, one after the other, with a failed one", async ({ page }) => {
  const api = new FakeApi();
  const [a, b, c] = ["Hausdach", "Scheune", "Garage"].map((name) => api.addInstallation({ name }));
  api.coverage[a!.id] = COVERAGE;
  api.on(`GET /api/installations/${b!.id}/coverage`, async (route) => {
    expect(api.count("GET", `/api/installations/${c!.id}/coverage`)).toBe(0);
    await route.fulfill({ status: 502, json: { error: "Datenbankabfrage fehlgeschlagen: boom" } });
  });
  await api.install(page);
  await page.goto("/");
  await page.getByRole("link", { name: "Datenbestand" }).click();
  await expect(page.getByRole("row", { name: "Hausdach" })).toContainText("34");
  await expect(page.getByRole("row", { name: "Hausdach" })).toContainText("31.07.2024, 20:55");
  await expect(page.getByRole("row", { name: "Scheune" })).toContainText("boom");
  await expect(page.getByRole("row", { name: "Garage" })).toContainText("Noch keine Daten");
});

test("plants without current data show for how long", async ({ page }) => {
  const api = new FakeApi();
  const hours = { Hausdach: 10 * 24 + 3, Scheune: 14, Garage: 25 };
  for (const [name, h] of Object.entries(hours)) {
    const { id } = api.addInstallation({ name });
    api.coverage[id] = { ...COVERAGE, lastRecord: new Date(Date.now() - h * 3_600_000).toISOString() };
  }
  await api.install(page);
  await page.goto("/data");
  await expect(page.getByRole("columnheader").nth(1)).toHaveText("Keine Daten seit");
  const cell = (name: string) => page.getByRole("row", { name }).getByRole("cell").nth(1);
  await expect(cell("Hausdach")).toHaveText("10 Tagen");
  await expect(cell("Scheune")).toHaveText("–");
  await expect(cell("Garage")).toHaveText("1 Tag");
});

test("the section fits on a phone", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Hausdach" });
  api.coverage[inst.id] = COVERAGE;
  await api.install(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`/installations/${inst.id}`);
  const grid = page.getByRole("table", { name: "Gespeicherte Daten je Monat" });
  await grid.scrollIntoViewIfNeeded();
  await expect(grid).toBeInViewport({ ratio: 1 });
  const cut = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(cut).toBe(0);
});
