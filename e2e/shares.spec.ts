import { expect, test } from "@playwright/test";
import { FakeApi, todayBerlin } from "./fakeApi.ts";

const inDays = (days: number) => {
  const day = new Date(`${todayBerlin()}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10).split("-").reverse().join(".");
};

// Against the real server: create a link, open it without a login, revoke it.
test("create, copy, open and revoke a public link", async ({ page, browser, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByLabel("Benutzername").fill("admin");
  await page.getByLabel("Passwort").fill("e2e-secret");
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByRole("heading", { name: "Übersicht" })).toBeVisible();
  const created = await page.request.post("/api/installations", {
    headers: { origin: new URL(page.url()).origin },
    data: { name: "Freigabe-Dach", enabled: false, source: { type: "local", directory: "/none" } },
  });
  const { id } = await created.json();
  try {
    await page.goto(`/installations/${id}`);
    await page.getByRole("button", { name: "Freigeben" }).click();
    const dialog = page.getByRole("dialog", { name: "„Freigabe-Dach“ freigeben" });
    await dialog.getByLabel("Für wen (optional)").fill("Oma");
    await dialog.getByRole("button", { name: "Link erstellen" }).click();
    const item = dialog.getByRole("listitem", { name: "Oma" });
    await expect(item).toContainText(`Gültig bis ${inDays(30)}`);
    await item.getByRole("button", { name: "Kopieren" }).click();
    await expect(item.getByRole("button", { name: "Kopiert" })).toBeVisible();
    const url = await page.evaluate(() => navigator.clipboard.readText());
    expect(url).toMatch(/\/share\/[\w-]{43}$/);

    const visitor = await browser.newPage();
    const response = await visitor.goto(url);
    expect(response!.headers()["x-robots-tag"]).toContain("noindex");
    expect(response!.headers()["referrer-policy"]).toBe("no-referrer");
    await expect(visitor.getByRole("heading", { name: "Freigabe-Dach" })).toBeVisible();
    await expect(visitor.getByRole("navigation")).toHaveCount(0);
    await expect(visitor.getByLabel("Passwort")).toHaveCount(0);

    await page.goto("/users");
    const listed = page.getByRole("listitem", { name: "Oma" });
    await expect(listed.getByRole("link", { name: "Freigabe-Dach" })).toBeVisible();
    await listed.getByRole("button", { name: "Widerrufen" }).click();
    await listed.getByRole("button", { name: "Ja, widerrufen" }).click();
    await expect(listed).toHaveCount(0);
    await visitor.reload();
    await expect(visitor.getByText(/Dieser Link ist nicht gültig/)).toBeVisible();
    await visitor.close();
  } finally {
    // Other tests expect a hub without installations.
    await page.request.delete(`/api/installations/${id}`, {
      headers: { origin: new URL(page.url()).origin },
    });
  }
});

test("choose an expiry", async ({ page }) => {
  const api = new FakeApi();
  const roof = api.addInstallation({ name: "Dach" });
  await api.install(page);
  await page.goto(`/installations/${roof.id}`);
  await page.getByRole("button", { name: "Freigeben" }).click();
  const create = page.getByRole("button", { name: "Link erstellen" });
  await page.getByLabel("Gültig").selectOption("Unbegrenzt");
  await create.click();
  await expect(page.getByText("Unbegrenzt gültig")).toBeVisible();
  await page.getByLabel("Gültig").selectOption("Bis zu einem Datum");
  await page.getByLabel("Letzter Tag").fill("2099-05-01");
  await create.click();
  await expect(page.getByText("Gültig bis 01.05.2099")).toBeVisible();
  expect(api.shares.map((s) => s.expiresOn)).toEqual([null, "2099-05-01"]);
});

test("an expired link is marked and can be removed", async ({ page }) => {
  const api = new FakeApi();
  const roof = api.addInstallation({ name: "Dach" });
  api.shares = [api.share(roof, { name: "Handwerker", expiresOn: "2026-01-31", expired: true })];
  await api.install(page);
  await page.goto("/users");
  const item = page.getByRole("listitem", { name: "Handwerker" });
  await expect(item).toContainText("Abgelaufen, galt bis 31.01.2026");
  await expect(item.getByRole("button", { name: "Kopieren" })).toHaveCount(0);
  await item.getByRole("button", { name: "Entfernen" }).click();
  await item.getByRole("button", { name: "Ja, entfernen" }).click();
  await expect(page.getByText(/Es gibt keine/)).toBeVisible();
});

test("the public page shows the values on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const api = new FakeApi();
  const time = new Date().toISOString();
  const inverter = { inverter: "WR 1", group: "nogroup", time, pac: 4200, eday: 21000, temperature: 40 };
  api.publicPlants.token = {
    "": { name: "Dach", timezone: "Europe/Berlin" },
    live: { dataTime: time, lastRecordAt: time, totalPac: 4200, totalEday: 21000, inverters: [inverter] },
    power: { date: todayBerlin(), series: [{ inverter: "WR 1", group: "nogroup", points: [[time, 4200]] }] },
    yield: { days: 30, total: [[todayBerlin(), 21000]], series: [] },
    history: { years: [], months: [] },
  };
  await api.install(page);
  await page.goto("/share/token");
  await expect(page.getByRole("heading", { name: "Dach" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Aktuell" })).toContainText("4,2");
  await expect(page.getByRole("region", { name: "Wechselrichter" })).toContainText("WR 1");
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(360);
  expect(api.calls.filter((c) => !c.path.startsWith("/api/public/"))).toEqual([]);
});

test("a link for all plants from the overview", async ({ page }) => {
  const api = new FakeApi();
  const roof = api.addInstallation({ name: "Dach" });
  api.shares = [api.share(roof, { name: "Oma" })];
  await api.install(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Freigeben" }).click();
  const dialog = page.getByRole("dialog", { name: "Alle Anlagen freigeben" });
  await dialog.getByLabel("Für wen (optional)").fill("Familie");
  await dialog.getByRole("button", { name: "Link erstellen" }).click();
  await expect(dialog.getByRole("listitem")).toHaveCount(1);
  await expect(dialog.getByRole("listitem", { name: "Familie" })).toBeVisible();
  expect(api.shares.map((s) => s.installationId)).toEqual([roof.id, null]);
  await page.goto("/users");
  await expect(page.getByRole("listitem", { name: "Familie" })).toContainText("Alle Anlagen");
});

test("visitors of a link for all go from the overview to a plant and back", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const api = new FakeApi();
  const time = new Date().toISOString();
  const live = (totalPac: number) => ({
    dataTime: time,
    lastRecordAt: time,
    totalPac,
    totalEday: 10000,
    inverters: [],
  });
  api.publicPlants.token = {
    "": {
      timezone: "Europe/Berlin",
      plants: [
        { id: "a", name: "Dach" },
        { id: "b", name: "Scheune" },
        { id: "c", name: "Garage" },
      ],
    },
    "plants/a/live": live(4000),
    "plants/b/live": live(2500),
    "plants/c/live": { dataTime: null, lastRecordAt: null, totalPac: 0, totalEday: 0, inverters: [] },
    "plants/b/power": { date: todayBerlin(), series: [] },
    "plants/b/yield": { days: 30, total: [], series: [] },
    "plants/b/history": { years: [], months: [] },
  };
  await api.install(page);
  await page.goto("/share/token");
  const total = page.getByRole("region", { name: "Zusammen" });
  await expect(total).toContainText("6,5");
  await expect(total).toContainText("2 von 3 Anlagen haben aktuelle Daten.");
  await expect(page.getByRole("article", { name: "Garage" })).toContainText("Noch keine Daten");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole("link", { name: "Scheune" }).click();
  await expect(page.getByRole("heading", { name: "Scheune" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Aktuell" })).toContainText("2,5");
  await page.getByRole("link", { name: "Alle Anlagen" }).click();
  await expect(total).toBeVisible();
  expect(api.calls.filter((c) => !c.path.startsWith("/api/public/"))).toEqual([]);
});
