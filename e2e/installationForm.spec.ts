import { expect, test } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

test("add an installation", async ({ page }) => {
  const api = new FakeApi();
  await api.install(page);
  await page.goto("/installations/new");
  await page.getByLabel("Name").fill("Scheune");
  await page.getByLabel("Host", { exact: true }).fill("192.168.1.20");
  await page.getByLabel("Benutzer").fill("solar");
  await page.locator("#password").fill("geheim");
  await page.getByLabel("Verzeichnis auf dem FTP-Server").fill("/export");
  await page.getByRole("button", { name: "Anlage anlegen" }).click();

  await expect(page.getByRole("heading", { name: "Scheune" })).toBeVisible();
  await expect(page.getByText("Anlage angelegt. Der erste Import läuft.")).toBeVisible();
  const post = api.calls.find((c) => c.method === "POST" && c.path === "/api/installations");
  expect(post?.body).toMatchObject({
    name: "Scheune",
    enabled: true,
    source: {
      type: "ftp",
      host: "192.168.1.20",
      username: "solar",
      password: "geheim",
      directory: "/export",
    },
  });

  await page.getByRole("link", { name: "Übersicht" }).first().click();
  await expect(page.getByTestId("inst-Scheune")).toBeVisible();
});

test("validation error is shown at the field and nothing is saved", async ({ page }) => {
  const api = new FakeApi();
  api.on("POST /api/installations", async (route) => {
    await route.fulfill({
      status: 400,
      json: {
        error: "Ungültige Eingaben",
        fields: { intervalSeconds: "Intervall muss eine ganze Zahl zwischen 60 und 86400 Sekunden sein" },
      },
    });
  });
  await api.install(page);
  await page.goto("/installations/new");
  await page.getByLabel("Name").fill("Scheune");
  await page.getByLabel("Abfrageintervall (Sekunden)").fill("10");
  await page.getByRole("button", { name: "Anlage anlegen" }).click();
  const interval = page.getByLabel("Abfrageintervall (Sekunden)");
  await expect(interval).toHaveAttribute("aria-invalid", "true");
  await expect(
    page.getByText("Intervall muss eine ganze Zahl zwischen 60 und 86400 Sekunden sein"),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/installations\/new$/);
  expect(api.installations).toHaveLength(0);
});

test("stored password is kept unless changed", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Hausdach" });
  await api.install(page);
  await page.goto(`/installations/${inst.id}/edit`);
  await expect(page.getByText("•••••••• gespeichert")).toBeVisible();
  await page.getByLabel("Benutzer").fill("neu");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Änderungen gespeichert.")).toBeVisible();
  const put = api.calls.find((c) => c.method === "PUT");
  expect(put?.body).toMatchObject({ source: { username: "neu" } });
  expect((put?.body as { source: Record<string, unknown> }).source).not.toHaveProperty("password");
});

test("rename asks for confirmation before saving", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Hausdach" });
  await api.install(page);
  await page.goto(`/installations/${inst.id}/edit`);
  await page.getByLabel("Name").fill("Hausdach Süd");
  await page.getByRole("button", { name: "Speichern" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText('Neue Daten werden unter system="Hausdach Süd" geschrieben');
  await expect(dialog).toContainText('system="Hausdach"');
  expect(api.count("PUT", `/api/installations/${inst.id}`)).toBe(0);

  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  expect(api.count("PUT", `/api/installations/${inst.id}`)).toBe(0);

  await page.getByRole("button", { name: "Speichern" }).click();
  await page.getByRole("button", { name: "Umbenennen und speichern" }).click();
  await expect(page.getByRole("heading", { name: "Hausdach Süd" })).toBeVisible();
  expect(api.count("PUT", `/api/installations/${inst.id}`)).toBe(1);
});

test("delete needs a confirmation naming the installation", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Scheune" });
  await api.install(page);
  await page.goto(`/installations/${inst.id}/edit`);
  await page.getByRole("button", { name: "Anlage löschen" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("„Scheune“ löschen?");
  await expect(dialog).toContainText("Daten bleiben in den Datenbanken erhalten");
  await dialog.getByRole("button", { name: "Löschen" }).click();
  await expect(page.getByRole("heading", { name: "Übersicht" })).toBeVisible();
  expect(api.installations).toHaveLength(0);
});

test("test connection uses the form values and saves nothing", async ({ page }) => {
  const api = new FakeApi();
  api.on("POST /api/installations/test", () => ({
    ok: true,
    message: "Verbunden – base_vars.js gefunden, 11 Wechselrichter",
    baseVarsFound: true,
    inverters: 11,
  }));
  await api.install(page);
  await page.goto("/installations/new");
  await page.getByLabel("Host", { exact: true }).fill("192.168.1.20");
  await page.locator("#password").fill("geheim");
  await page.getByRole("button", { name: "Verbindung testen" }).click();
  await expect(page.getByText("Verbunden – base_vars.js gefunden, 11 Wechselrichter")).toBeVisible();
  const call = api.calls.find((c) => c.path === "/api/installations/test");
  expect(call?.body).toMatchObject({ source: { type: "ftp", host: "192.168.1.20", password: "geheim" } });
  expect(api.count("POST", "/api/installations")).toBe(0);

  api.on("POST /api/installations/test", () => ({ ok: false, error: "Anmeldung fehlgeschlagen (530)" }));
  await page.getByRole("button", { name: "Verbindung testen" }).click();
  await expect(page.getByText("Anmeldung fehlgeschlagen (530)")).toBeVisible();
});
