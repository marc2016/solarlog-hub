import { expect, test, type Page } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

async function setup(page: Page) {
  const api = new FakeApi();
  for (const name of ["Altes Scheunendach", "Müller", "Scheune"]) api.addInstallation({ name });
  api.addInstallation({ name: "Nachbar", observed: true });
  await api.install(page);
  return {
    api,
    field: page.getByRole("combobox", { name: "Anlage suchen" }),
    hits: page.getByRole("listbox", { name: "Anlagen" }).getByRole("option"),
  };
}

test("a few letters and Enter lead to the plant", async ({ page }) => {
  const { field, hits } = await setup(page);
  await page.goto("/databases");
  await expect(page.getByRole("heading", { name: "Datenbanken" })).toBeVisible();
  await page.keyboard.press("/");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await expect(hits).toHaveText(["Altes Scheunendach", "Müller", "Scheune", "NachbarBeobachtet"]);
  await page.keyboard.type("sch");
  await expect(hits).toHaveText(["Scheune", "Altes Scheunendach"]);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/installations/id-3");
  await expect(field).toBeHidden();

  // From one plant to the next, starting with an empty field again.
  await page.keyboard.press("Control+k");
  await expect(field).toHaveValue("");
  await page.keyboard.press("ArrowDown");
  await expect(hits.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(hits.nth(3)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/installations/id-4");
  await expect(page.getByRole("heading", { name: "Nachbar" })).toBeVisible();
});

test("open and choose with the mouse, close without choosing", async ({ page }) => {
  const { field, hits } = await setup(page);
  await page.goto("/");
  const button = page.getByRole("button", { name: "Anlage suchen" });
  await button.click();
  await expect(field).toBeFocused();
  await field.fill("xyz");
  await expect(page.getByText("Keine Anlage gefunden.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(field).toBeHidden();
  await button.click();
  await field.fill("mueller");
  await hits.getByText("Müller").click();
  await expect(page).toHaveURL("/installations/id-2");
  await expect(field).toBeHidden();
});

test("a slash in a field stays a slash", async ({ page }) => {
  const { field } = await setup(page);
  await page.goto("/installations/new");
  const name = page.getByLabel("Name", { exact: true });
  await name.fill("");
  await name.press("/");
  await expect(name).toHaveValue("/");
  await expect(field).toBeHidden();
});

test("shows when the plants cannot be loaded", async ({ page }) => {
  const { api } = await setup(page);
  await page.goto("/databases");
  await expect(page.getByRole("heading", { name: "Datenbanken" })).toBeVisible();
  api.on("GET /api/installations", async (route) => {
    await route.fulfill({ status: 500, json: { error: "kaputt" } });
  });
  await page.keyboard.press("/");
  await expect(page.getByText("Anlagen konnten nicht geladen werden: kaputt")).toBeVisible();
});

test("starts empty when it is opened again at once", async ({ page }) => {
  const { field, hits } = await setup(page);
  await page.goto("/databases");
  await page.getByRole("button", { name: "Anlage suchen" }).click();
  await field.fill("sch");
  await expect(hits).toHaveCount(2);
  // Without a pause the browser reports closing and opening as a single toggle event.
  await page.evaluate(() => {
    const panel = document.getElementById("search-panel")!;
    panel.hidePopover();
    panel.showPopover();
  });
  await expect(field).toHaveValue("");
  await expect(hits).toHaveCount(4);
});
