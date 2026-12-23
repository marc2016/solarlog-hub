import { expect, test } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

test("change the bucket and test the connection; the token is kept", async ({ page }) => {
  const api = new FakeApi();
  api.on("POST /api/databases/test", () => ({ ok: true, message: "Verbunden – Bucket beschreibbar" }));
  await api.install(page);
  await page.goto("/databases");
  await page.getByTestId("db-InfluxDB").getByRole("link", { name: "InfluxDB" }).click();
  await expect(page.getByLabel("Bucket")).toHaveValue("solar");
  await expect(page.getByText("•••••••• gespeichert")).toBeVisible();

  await page.getByLabel("Bucket").fill("solar2");
  await page.getByRole("button", { name: "Verbindung testen" }).click();
  await expect(page.getByText("Verbunden – Bucket beschreibbar")).toBeVisible();
  expect(api.calls.find((c) => c.path === "/api/databases/test")?.body).toEqual({
    databaseId: "db-1",
    type: "influxdb2",
    settings: { url: "http://influxdb:8086", org: "home", bucket: "solar2" },
  });

  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText(/Gespeichert\. Die nächsten Importe/)).toBeVisible();
  expect(api.databases[0]).toMatchObject({ settings: { bucket: "solar2" }, secretsSet: ["token"] });
});

test("add a database of another type: the form follows its fields", async ({ page }) => {
  const api = new FakeApi();
  await api.install(page);
  await page.goto("/databases");
  await page.getByRole("link", { name: "Datenbank hinzufügen" }).click();
  await page.getByLabel("Typ").selectOption("Andere Datenbank");
  await expect(page.getByLabel("Bucket")).toHaveCount(0);
  await page.getByLabel("Name").fill("Zweite");
  await page.getByLabel("Server").fill("db.local");
  await page.getByLabel("Kennwort").fill("geheim");
  await page.getByRole("button", { name: "Speichern" }).click();

  const card = page.getByTestId("db-Zweite");
  await expect(card).toContainText("db.local");
  await expect(card).not.toContainText("Live-Werte");
  await expect(page.getByTestId("db-InfluxDB")).toContainText("Live-Werte");
});

test("validation errors appear at the field", async ({ page }) => {
  const api = new FakeApi();
  api.on("PUT /api/databases/db-1", async (route) => {
    await route.fulfill({
      status: 400,
      json: { error: "Ungültige Eingaben", fields: { "settings.url": "URL ist erforderlich" } },
    });
  });
  await api.install(page);
  await page.goto("/databases/db-1/edit");
  await page.getByLabel("URL").fill("");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.locator("#url-error")).toHaveText("URL ist erforderlich");
});

test("removing a database asks first", async ({ page }) => {
  const api = new FakeApi();
  await api.install(page);
  await page.goto("/databases/db-1/edit");
  await page.getByRole("button", { name: "Datenbank entfernen" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("„InfluxDB“ entfernen?");
  await expect(dialog).toContainText("Die gespeicherten Daten bleiben erhalten");
  await dialog.getByRole("button", { name: "Entfernen" }).click();
  await expect(page.getByText("Noch keine Datenbank eingerichtet")).toBeVisible();
});
