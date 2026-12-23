import { expect, test } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

test("without plant facts there is no revenue section and the form section is closed", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Hausdach" });
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  await expect(page.getByRole("heading", { name: "Import" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Erlös" })).toHaveCount(0);
  await page.getByRole("link", { name: "Bearbeiten" }).click();
  await expect(page.getByText("Vergütung und Anlagendaten (optional)")).toBeVisible();
  await expect(page.getByLabel("Einspeisevergütung")).toBeHidden();
  expect(api.count("GET", `/api/installations/${inst.id}/revenue`)).toBe(0);
});

test("stored facts are shown with a decimal comma and sent as typed", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Hausdach", plant: { feedInTariff: 8.11, cost: 12500 } });
  let sent: unknown;
  api.on(`PUT /api/installations/${inst.id}`, async (route, body) => {
    sent = (body as { plant: unknown }).plant;
    await route.fulfill({
      status: 400,
      json: { error: "Ungültige Eingaben", fields: { "plant.cost": "Bitte ohne Tausenderpunkt eingeben" } },
    });
  });
  await api.install(page);
  await page.goto(`/installations/${inst.id}/edit`);
  await expect(page.getByLabel("Einspeisevergütung")).toHaveValue("8,11");
  await page.getByLabel("Anschaffungskosten").fill("13.500");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Bitte ohne Tausenderpunkt eingeben")).toBeVisible();
  await expect(page.getByLabel("Anschaffungskosten")).toHaveValue("13.500");
  expect(sent).toMatchObject({ feedInTariff: "8,11", cost: "13.500", peakPower: "" });
});

test("amounts, payback and their limits", async ({ page }) => {
  const api = new FakeApi();
  const inst = api.addInstallation({ name: "Hausdach", plant: { feedInTariff: 8.11 } });
  api.revenue[inst.id] = {
    today: 3.25,
    month: 71.4,
    year: 512.3,
    total: 5432.1,
    since: "2019-05-02",
    incomplete: true,
    estimated: true,
    payback: { cost: 12500, share: 0.434, expectedOn: "2034-06-11" },
  };
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  const section = page.getByRole("region", { name: "Erlös" });
  await expect(section).toContainText("3,25 €");
  await expect(section).toContainText("Seit 02.05.2019");
  await expect(section).toContainText("5.432,10 €");
  await expect(section).toContainText("43 % von 12.500 € eingespielt, voraussichtlich ganz bis Juni 2034");
  await expect(section).toContainText("Geschätzt");
  await expect(section).toContainText("beginnen erst am 02.05.2019");
});
