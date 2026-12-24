import { expect, test } from "@playwright/test";

// Runs against the real server (no API stub): password from playwright.config.ts.
test("wrong password, login and logout", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Benutzername").fill("admin");
  await page.getByLabel("Passwort").fill("falsch");
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByText("Benutzername oder Passwort falsch")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Übersicht" })).toHaveCount(0);

  await page.getByLabel("Passwort").fill("e2e-secret");
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByRole("heading", { name: "Übersicht" })).toBeVisible();

  // A deep link works with the session.
  await page.goto("/databases");
  await expect(page.getByRole("heading", { name: "Datenbanken" })).toBeVisible();

  await page.getByRole("button", { name: "Abmelden" }).click();
  await expect(page.getByLabel("Passwort")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Passwort")).toBeVisible();
});

test("too many attempts show a waiting hint", async ({ page }) => {
  await page.route("**/api/login", (r) =>
    r.fulfill({ status: 429, json: { error: "Zu viele Fehlversuche." } }),
  );
  await page.goto("/");
  await page.getByLabel("Benutzername").fill("admin");
  await page.getByLabel("Passwort").fill("x");
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByText(/Bitte warte 15 Minuten/)).toBeVisible();
});
