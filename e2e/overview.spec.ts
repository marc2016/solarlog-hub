import { expect, test } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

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
  await expect(good.getByText("12,4 kWh")).toBeVisible();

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
  const cut = await page.evaluate(() =>
    [document.documentElement, document.querySelector(".nav")!].map((e) => e.scrollWidth - e.clientWidth),
  );
  expect(cut).toEqual([0, 0]);
});
