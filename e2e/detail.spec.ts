import { expect, test } from "@playwright/test";
import { FakeApi, todayBerlin } from "./fakeApi.ts";

function withData(api: FakeApi) {
  const inst = api.addInstallation({ name: "Hausdach" });
  const now = new Date().toISOString();
  api.live[inst.id] = {
    dataTime: now,
    lastRecordAt: now,
    totalPac: 5300,
    totalEday: 18_200,
    inverters: [
      { inverter: "WR 1", group: "Süd", time: now, pac: 3100, eday: 10_100, temperature: 34 },
      { inverter: "WR 2", group: "Nord", time: now, pac: 2200, eday: 8100, temperature: 31 },
    ],
  };
  const curve = (date: string, peak: number) => ({
    date,
    series: ["WR 1", "WR 2"].map((inverter, k) => ({
      inverter,
      group: k === 0 ? "Süd" : "Nord",
      points: Array.from({ length: 6 }, (_, i) => [
        `${date}T${String(9 + i).padStart(2, "0")}:00:00Z`,
        peak * (i + 1),
      ]),
    })),
  });
  api.power[`${inst.id}|${todayBerlin()}`] = curve(todayBerlin(), 100);
  api.power[`${inst.id}|2024-06-21`] = curve("2024-06-21", 500);
  api.yieldData[inst.id] = { days: 30, total: [[todayBerlin(), 18_200]], series: [] };
  return inst;
}

test("import now shows running and then the new result", async ({ page }) => {
  const api = new FakeApi();
  const inst = withData(api);
  const st = api.status[inst.id] as Record<string, unknown>;
  api.on(`POST /api/installations/${inst.id}/import`, async (route) => {
    st.running = true;
    setTimeout(() => {
      st.running = false;
      st.lastRun = {
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        result: "success",
        error: null,
        filesRead: 2,
        pointsWritten: 1234,
        lastRecordAt: new Date().toISOString(),
        databases: [
          { id: "1", name: "InfluxDB", pointsWritten: 1234, lastRecordAt: null, error: null },
          { id: "2", name: "Zweite", pointsWritten: 0, lastRecordAt: null, error: "disk full" },
        ],
      };
    }, 2000);
    await route.fulfill({ status: 202, json: { started: true } });
  });
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  const button = page.getByRole("button", { name: "Jetzt importieren" });
  await button.click();
  await expect(page.getByRole("button", { name: "Import läuft …" })).toBeDisabled();
  await expect(page.getByText("2 Dateien gelesen, 1.234 Punkte geschrieben")).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByText("InfluxDB: 1.234 Punkte geschrieben")).toBeVisible();
  await expect(page.getByText("Zweite: disk full")).toBeVisible();
  await expect(button).toBeEnabled();
});

test("current values, charts and an earlier day", async ({ page }) => {
  const api = new FakeApi();
  const inst = withData(api);
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  await expect(page.getByText("5,30 kW")).toBeVisible();
  const table = page.getByRole("region", { name: "Wechselrichter" });
  await expect(table.getByRole("row", { name: /WR 1 Süd 3,10 kW 10,1 kWh 34 °C/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /Leistungskurve am/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /Tagesertrag/ })).toBeVisible();

  await page.getByLabel("Datum der Leistungskurve").fill("2024-06-21");
  await expect(page.getByRole("heading", { name: "Leistung am 21.06.2024" })).toBeVisible();
  await expect.poll(() => api.calls.some((c) => c.path.endsWith("/power") && c.method === "GET")).toBe(true);
  await page.getByText("Als Tabelle anzeigen").first().click();
  await expect(page.getByRole("cell", { name: "6,00 kW" }).first()).toBeVisible(); // 2 × 500 W × 6 summed
});

test("no data yet", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Neu" });
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  await expect(page.getByText("Noch keine Daten für diesen Tag")).toBeVisible();
  await expect(page.getByRole("region", { name: "Tagesertrag" }).getByText("Noch keine Daten")).toBeVisible();
  await expect(page.locator(".chart canvas")).toHaveCount(0);
});

test("phone width: no horizontal scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const api = new FakeApi();
  const inst = withData(api);
  await api.install(page);
  for (const path of [
    "/",
    `/installations/${inst.id}`,
    `/installations/${inst.id}/edit`,
    "/databases",
    "/databases/db-1/edit",
    "/alerts",
  ]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const [scroll, width] = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      window.innerWidth,
    ]);
    expect(scroll, path).toBeLessThanOrEqual(width);
  }
  await page.goto(`/installations/${inst.id}`);
  await page.screenshot({ path: "test-results/detail-390.png", fullPage: true });
});
