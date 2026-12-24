import { expect, test } from "@playwright/test";
import { FakeApi, type FakeInstallation } from "./fakeApi.ts";

test("empty configuration shows the setup steps", async ({ page }) => {
  const api = new FakeApi();
  api.databases = [];
  await api.install(page);
  await page.goto("/");
  const setup = page.getByRole("region", { name: "Einrichtung" });
  await expect(setup.getByRole("link", { name: "Datenbank einrichten" })).toHaveAttribute(
    "href",
    "/databases/new",
  );
  await expect(setup.getByRole("link", { name: "Anlage hinzufügen" })).toHaveAttribute(
    "href",
    "/installations/new",
  );
});

test("a failed import is highlighted with message and time", async ({ page }) => {
  const api = new FakeApi();
  const ok = api.addInstallation({ name: "Hausdach" });
  const bad = api.addInstallation({ name: "Scheune" });
  api.live[ok.id] = {
    dataTime: new Date().toISOString(),
    lastRecordAt: new Date().toISOString(),
    totalPac: 4250,
    totalEday: 12_400,
    inverters: [
      {
        inverter: "WR 1",
        group: "nogroup",
        time: new Date().toISOString(),
        pac: 4250,
        eday: 12_400,
        temperature: 30,
      },
    ],
  };
  Object.assign(api.status[bad.id] as object, {
    lastRun: {
      startedAt: "2026-06-21T10:00:00Z",
      finishedAt: "2026-06-21T10:00:05Z",
      result: "error",
      error: "connect ECONNREFUSED 192.168.1.20:21",
      filesRead: 0,
      pointsWritten: 0,
      lastRecordAt: null,
      databases: [],
    },
  });
  await api.install(page);
  await page.goto("/");

  const good = page.getByTestId("inst-Hausdach");
  await expect(good.getByText("4,25 kW")).toBeVisible();
  await expect(good.locator(".stats").getByText("12,4 kWh")).toBeVisible();

  const failed = page.getByTestId("inst-Scheune");
  await expect(failed).toHaveClass(/failed/);
  await expect(failed.getByText("Fehler", { exact: true })).toBeVisible();
  await expect(failed.getByText("connect ECONNREFUSED 192.168.1.20:21")).toBeVisible();
  await expect(failed.getByText("Letzter Import 21.06.2026, 12:00")).toBeVisible();
});

test("a plant without recent values shows when the last data came", async ({ page }) => {
  const api = new FakeApi();
  const old = api.addInstallation({ name: "Hausdach" });
  api.addInstallation({ name: "Scheune" });
  api.live[old.id] = {
    dataTime: null,
    lastRecordAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
    totalPac: 0,
    totalEday: 0,
    inverters: [],
  };
  await api.install(page);
  await page.goto("/");
  await expect(
    page.getByTestId("inst-Hausdach").getByText(/^Letzte Daten vom .+ \(vor 3 Tagen\)$/),
  ).toBeVisible();
  await expect(page.getByTestId("inst-Scheune").getByText("Noch keine Daten gespeichert.")).toBeVisible();
});

test("refreshes every 30 s and pauses while hidden", async ({ page }) => {
  await page.clock.install();
  const api = new FakeApi();
  api.addInstallation({ name: "Hausdach" });
  await api.install(page);
  await page.goto("/");
  await expect(page.getByTestId("inst-Hausdach")).toBeVisible();
  const before = api.count("GET", "/api/status");

  await page.clock.runFor(31_000);
  await expect.poll(() => api.count("GET", "/api/status")).toBe(before + 1);

  // Hidden tab: no polling.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.runFor(95_000);
  expect(api.count("GET", "/api/status")).toBe(before + 1);
});

/** A plant with values of 21 June 2026, 13:30, two inverters and three stored days. */
function addPlantWithCharts(api: FakeApi, name: string): FakeInstallation {
  const inst = api.addInstallation({ name });
  api.live[inst.id] = {
    dataTime: "2026-06-21T11:30:00Z",
    lastRecordAt: "2026-06-21T11:30:00Z",
    totalPac: 3000,
    totalEday: 12_000,
    inverters: [],
  };
  const points = (factor: number) => [
    ["2026-06-21T04:00:00Z", 100 * factor],
    ["2026-06-21T10:00:00Z", 2000 * factor],
    ["2026-06-21T11:30:00Z", 1000 * factor],
  ];
  api.power[`${inst.id}|2026-06-21`] = {
    date: "2026-06-21",
    series: [
      { inverter: "WR 1", group: "nogroup", points: points(1) },
      { inverter: "WR 2", group: "nogroup", points: points(2) },
    ],
  };
  // Nothing is stored for today yet.
  api.yieldData[inst.id] = {
    days: 21,
    total: [
      ["2026-06-01", 40_000],
      ["2026-06-03", 30_000],
      ["2026-06-20", 20_000],
    ],
    series: [],
  };
  return inst;
}

test("small charts show today and the month", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-06-21T11:31:00Z"));
  const api = new FakeApi();
  addPlantWithCharts(api, "Hausdach");
  await api.install(page);
  await page.goto("/");
  const card = page.getByTestId("inst-Hausdach");

  const curve = card.getByRole("img", { name: "Leistung heute, höchstens 6,00 kW" });
  await expect(card.getByText("max. 6,00 kW")).toBeVisible();
  const box = (await curve.boundingBox())!;
  // 12:00 is 6 of the 14 hours between 06:00 and 20:00.
  await curve.hover({ position: { x: (box.width * 6) / 14, y: 10 } });
  await expect(card.getByText("12:00", { exact: true })).toBeVisible();
  await expect(card.getByText("6,00 kW", { exact: true })).toBeVisible();

  // 40 + 30 + 20 kWh, and 12 kWh of today from the current values
  const month = card.getByRole("img", { name: "Tageserträge im Juni, zusammen 102 kWh" });
  await expect(month.locator("span")).toHaveCount(30);
  await month.hover({ position: { x: (box.width * 2.5) / 30, y: 10 } });
  await expect(card.getByText("3. Juni")).toBeVisible();
  await expect(card.getByText("30,0 kWh")).toBeVisible();
  await month.hover({ position: { x: (box.width * 1.5) / 30, y: 10 } });
  await expect(card.getByText("2. Juni")).toBeVisible();
  await expect(card.getByText("–", { exact: true })).toBeVisible();
});

test("plants without current data have no empty charts", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-06-21T11:31:00Z"));
  const api = new FakeApi();
  const paused = addPlantWithCharts(api, "Scheune");
  const stopped = api.addInstallation({ name: "Werkstatt" });
  const none = { dataTime: null, totalPac: 0, totalEday: 0, inverters: [] };
  api.live[paused.id] = { ...none, lastRecordAt: "2026-06-03T15:00:00Z" };
  api.power = {};
  api.live[stopped.id] = { ...none, lastRecordAt: "2025-07-01T15:00:00Z" };
  await api.install(page);
  await page.goto("/");

  const card = page.getByTestId("inst-Scheune");
  await expect(card.getByText("Noch keine Daten", { exact: true })).toBeVisible();
  await expect(card.getByRole("img", { name: "Tageserträge im Juni, zusammen 90,0 kWh" })).toBeVisible();

  await expect(page.getByTestId("inst-Werkstatt").getByText(/^Letzte Daten vom/)).toBeVisible();
  await expect(page.getByTestId("inst-Werkstatt").getByRole("img")).toHaveCount(0);
  expect(api.count("GET", `/api/installations/${stopped.id}/power`)).toBe(0);
  expect(api.count("GET", `/api/installations/${stopped.id}/yield`)).toBe(0);
});

test("the small charts are only reloaded for new data", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-06-21T11:31:00Z") });
  const api = new FakeApi();
  const { id } = addPlantWithCharts(api, "Hausdach");
  await api.install(page);
  await page.goto("/");
  await expect(page.getByText("max. 6,00 kW")).toBeVisible();
  const loads = () => api.count("GET", `/api/installations/${id}/power`);
  const refreshes = () => api.count("GET", `/api/installations/${id}/live`);
  const [first, refreshed] = [loads(), refreshes()];

  await page.clock.runFor(31_000);
  await expect.poll(refreshes).toBe(refreshed + 1);
  expect(loads()).toBe(first);

  Object.assign(api.live[id] as object, { dataTime: "2026-06-21T11:35:00Z" });
  await page.clock.runFor(30_000);
  await expect.poll(loads).toBe(first + 1);
});

test("a failed chart query leaves the current values", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-06-21T11:31:00Z"));
  const api = new FakeApi();
  const { id } = addPlantWithCharts(api, "Hausdach");
  api.on(`GET /api/installations/${id}/yield`, (route) =>
    route.fulfill({ status: 502, json: { error: "Datenbankabfrage fehlgeschlagen: timeout" } }),
  );
  await api.install(page);
  await page.goto("/");
  await expect(page.getByText("3,00 kW")).toBeVisible();
  await expect(
    page.getByText("Diagramme nicht verfügbar: Datenbankabfrage fehlgeschlagen: timeout"),
  ).toBeVisible();
});

test("the small charts fit on a phone", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-06-21T11:31:00Z"));
  const api = new FakeApi();
  addPlantWithCharts(api, "Hausdach");
  await api.install(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  await expect(page.getByText("max. 6,00 kW")).toBeVisible();
  const cut = await page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll(".mini-head")].map(
      (e) => e.scrollWidth - e.clientWidth,
    ),
  );
  expect(cut).toEqual([0, 0, 0]);
});

test("the navigation fits on a phone", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Hausdach" });
  await api.install(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`/installations/${inst.id}`);
  // Phones bring their own fonts: leave room for one that is wider than usual.
  await page.addStyleTag({ content: "* { letter-spacing: 0.03em !important }" });
  await expect(page.getByRole("button", { name: "Abmelden" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Aktuelle Warnungen" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Anlage suchen" })).toBeInViewport({ ratio: 1 });
  const cut = await page.evaluate(() =>
    [document.documentElement, document.querySelector(".nav")!].map((e) => e.scrollWidth - e.clientWidth),
  );
  expect(cut).toEqual([0, 0]);
});
