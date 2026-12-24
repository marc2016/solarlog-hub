import { expect, test } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

// Against the real server: a writer creates a reader, who then logs in.
test("create a reader, who sees everything and changes nothing", async ({ page }) => {
  const login = async (name: string, password: string) => {
    await page.getByLabel("Benutzername").fill(name);
    await page.getByLabel("Passwort").fill(password);
    await page.getByRole("button", { name: "Anmelden" }).click();
    await expect(page.getByRole("heading", { name: "Übersicht" })).toBeVisible();
  };
  await page.goto("/");
  await login("admin", "e2e-secret");
  await page.getByRole("link", { name: "Benutzer" }).click();
  await expect(page.getByRole("row", { name: /admin \(du\)/ })).toContainText("Lesen und schreiben");
  await page.getByRole("link", { name: "Benutzer hinzufügen" }).click();
  await page.getByLabel("Benutzername").fill("anna");
  await page.getByLabel("Passwort").fill("kurz");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Passwort braucht mindestens 8 Zeichen")).toBeVisible();
  await page.getByLabel("Passwort").fill("sonnenschein");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("row", { name: "anna Lesen" })).toBeVisible();

  await page.getByRole("button", { name: "Abmelden" }).click();
  await login("anna", "sonnenschein");
  await expect(page.getByText(/noch nicht fertig eingerichtet/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Benutzer" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Anlage hinzufügen" })).toHaveCount(0);
  await page.goto("/users");
  await expect(page.getByText("Dafür brauchst du Schreibrechte.")).toBeVisible();

  await page.getByRole("button", { name: "Abmelden" }).click();
  await login("admin", "e2e-secret");
  await page.getByRole("link", { name: "Benutzer" }).click();
  await page.getByRole("link", { name: "anna" }).click();
  await page.getByRole("button", { name: "Benutzer löschen" }).click();
  await page.getByRole("button", { name: "Löschen", exact: true }).click();
  await expect(page.getByText("„anna“ ist gelöscht.")).toBeVisible();
  await expect(page.getByRole("row", { name: "anna Lesen" })).toHaveCount(0);
});

test("a reader gets no buttons for changes", async ({ page }) => {
  const api = new FakeApi();
  api.user = { name: "anna", role: "read" };
  const roof = api.addInstallation({ name: "Dach" });
  await api.install(page);
  await page.goto(`/installations/${roof.id}`);
  await expect(page.getByRole("heading", { name: "Dach" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Jetzt importieren" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Bearbeiten" })).toHaveCount(0);
  await page.goto("/databases");
  await expect(page.getByTestId("db-InfluxDB")).toContainText("solar");
  await expect(page.getByRole("link", { name: /InfluxDB|Datenbank hinzufügen/ })).toHaveCount(0);
  await page.goto("/alerts");
  await expect(page.getByRole("status")).toHaveText("Zurzeit gibt es keine Warnungen.");
  await expect(page.getByRole("heading", { name: "Empfänger" })).toHaveCount(0);
  await page.goto(`/installations/${roof.id}/edit`);
  await expect(page.getByText("Dafür brauchst du Schreibrechte.")).toBeVisible();
});
