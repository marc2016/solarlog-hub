import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

const backup = (day: number) => ({
  name: `backup_data_${day}.01.19.dat`,
  kind: "data",
  size: 3888,
  date: `2019-01-${day}`,
});
const config = { name: "config_1a2b.dat", kind: "config", size: 20538, date: "2025-06-09" };
const TITLE = "Sicherungen des Solar-Log";

test("lists the backups and downloads one", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Dach" });
  api.backups[inst.id] = [config, ...[27, 26, 25, 24, 23, 22].map(backup)];
  api.on(`GET /api/installations/${inst.id}/backups/config_1a2b.dat`, async (route) => {
    await route.fulfill({
      contentType: "application/octet-stream",
      headers: { "content-disposition": "attachment; filename*=UTF-8''config_1a2b.dat" },
      body: "secret",
    });
  });
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  const section = page.getByRole("region", { name: TITLE });
  await expect(section.getByRole("row").nth(1)).toContainText(
    /09\.06\.2025\s*Konfiguration\s*config_1a2b\.dat\s*20,5 KB/,
  );
  await expect(section.getByText("backup_data_22.01.19.dat")).toBeHidden();
  await section.getByText("2 weitere anzeigen").click();
  await expect(section.getByText("backup_data_22.01.19.dat")).toBeVisible();
  await page.setViewportSize({ width: 360, height: 800 });
  const button = section.getByRole("button", { name: "config_1a2b.dat herunterladen" });
  await button.scrollIntoViewIfNeeded();
  await expect(button).toBeInViewport({ ratio: 1 });
  const saved = page.waitForEvent("download");
  await button.click();
  const file = await saved;
  expect(file.suggestedFilename()).toBe("config_1a2b.dat");
  expect(await readFile(await file.path(), "utf8")).toBe("secret");
});

test("says when there are none, and when a download fails", async ({ page }) => {
  const api = new FakeApi();
  const empty = api.addInstallation({ name: "Leer" });
  const full = api.addInstallation({ name: "Dach" });
  api.backups[full.id] = [config];
  api.on(`GET /api/installations/${full.id}/backups/config_1a2b.dat`, async (route) => {
    await route.fulfill({ status: 404, json: { error: "Die Datei gibt es nicht mehr" } });
  });
  await api.install(page);
  await page.goto(`/installations/${empty.id}`);
  const section = page.getByRole("region", { name: TITLE });
  await expect(section.getByText("liegen keine Sicherungen")).toBeVisible();
  await page.goto(`/installations/${full.id}`);
  await section.getByRole("button", { name: "config_1a2b.dat herunterladen" }).click();
  await expect(section.getByRole("alert")).toHaveText("Die Datei gibt es nicht mehr");
});

test("not for readers and HTTP sources", async ({ page }) => {
  const api = new FakeApi();
  const ftp = api.addInstallation({ name: "Dach" });
  const http = api.addInstallation({ name: "Web", source: { type: "http", url: "http://10.0.0.1/" } });
  await api.install(page);
  await page.goto(`/installations/${http.id}`);
  await expect(page.getByRole("heading", { name: "Datenbestand" })).toBeVisible();
  await expect(page.getByRole("region", { name: TITLE })).toHaveCount(0);
  api.user = { name: "oma", role: "read" };
  await page.goto(`/installations/${ftp.id}`);
  await expect(page.getByRole("heading", { name: "Datenbestand" })).toBeVisible();
  await expect(page.getByRole("region", { name: TITLE })).toHaveCount(0);
  expect(api.count("GET", `/api/installations/${ftp.id}/backups`)).toBe(0);
});
