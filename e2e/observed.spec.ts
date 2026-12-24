import { expect, test } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

test("add an observed plant from a web page", async ({ page }) => {
  const api = new FakeApi();
  api.addInstallation({ name: "Hausdach" });
  await api.install(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Beobachtete Anlagen" })).toHaveCount(0);

  await page.getByRole("link", { name: "Anlage hinzufügen" }).first().click();
  await page.getByLabel("Name", { exact: true }).fill("Nachbar");
  await page.getByLabel("Quelle").selectOption("Webseite des Solar-Log");
  await expect(page.getByLabel("Host")).toHaveCount(0);
  await page.getByLabel("Adresse").fill("http://pv.example/solar/");
  await page.getByLabel("Fremde Anlage, nur zur Beobachtung").check();
  await page.getByRole("button", { name: "Anlage anlegen" }).click();
  await expect(page.getByRole("heading", { name: "Nachbar" })).toBeVisible();
  expect(api.calls.find((c) => c.method === "POST" && c.path === "/api/installations")?.body).toMatchObject({
    observed: true,
    source: { type: "http", url: "http://pv.example/solar/" },
  });

  await page.getByRole("link", { name: "Übersicht" }).first().click();
  const section = page.getByRole("region", { name: "Beobachtete Anlagen" });
  await expect(section.getByTestId("inst-Nachbar")).toContainText("Web: http://pv.example/solar/");
  await expect(section.getByTestId("inst-Hausdach")).toHaveCount(0);
});
