import { expect, test, type Page } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

const INFO = {
  peakPower: 75.15,
  describedPower: null,
  modules: "Beispiel P2100, 225Wp_334 Module",
  moduleCount: 334,
  moduleCountEstimated: false,
  moduleWatts: 225,
  inverterText: "Kostal PICO 10.1",
  orientation: "Süd, 25°",
  commissioning: "29.06.2010",
  commissionedOn: "2010-06-29",
  site: "Musterstadt",
  logger: "Solar-Log 1000, Firmware 3.6.0",
  inverters: [
    {
      name: "WR 01",
      type: "Kostal",
      power: 10800,
      strings: [
        { name: "3 x 12 Module", power: 8100 },
        { name: "1 x 12 Module", power: 2700 },
      ],
    },
    { name: "WR 02", type: "Kostal", power: 10125, strings: [] },
  ],
};

async function openPage(page: Page, plant?: Record<string, unknown>, info: unknown = INFO, role = "write") {
  const api = new FakeApi();
  api.user = { name: "marc", role: role as "read" | "write" };
  const inst = api.addInstallation({ name: "Schule", plant });
  api.plantInfo[inst.id] = info;
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  return { api, inst, section: page.getByRole("region", { name: "Anlagendaten aus dem Solar-Log" }) };
}

test("shows modules, size and inverters", async ({ page }) => {
  const { section } = await openPage(page);
  await expect(section).toContainText("75,15 kWp");
  await expect(section).toContainText("334");
  await expect(section).toContainText("225 W");
  await expect(section).toContainText("29.06.2010");
  await section.getByText("2 Wechselrichter im Einzelnen").click();
  await expect(section.getByRole("row", { name: /WR 01/ })).toContainText("3 x 12 Module (8,1 kWp)");
});

test("marks an estimated number of modules", async ({ page }) => {
  const { section } = await openPage(page, undefined, {
    ...INFO,
    moduleCount: 546,
    moduleCountEstimated: true,
  });
  await expect(section).toContainText("etwa 546 (geschätzt aus Anlagenleistung und Modultyp)");
});

test("takes over what is missing and keeps the rest", async ({ page }) => {
  const { api, inst, section } = await openPage(page, { feedInTariff: 30, commissionedOn: "2010-07-01" });
  api.on(`PUT /api/installations/${inst.id}`, (_route, body) => Object.assign(inst, body));
  await expect(section).toContainText("Im Hub noch nicht eingetragen: Leistung (75,15 kWp).");
  await section.getByRole("button", { name: "Übernehmen" }).click();
  await expect(section.getByRole("button", { name: "Übernehmen" })).toHaveCount(0);
  expect(api.calls.findLast((c) => c.method === "PUT")!.body).toEqual({
    plant: { feedInTariff: 30, commissionedOn: "2010-07-01", peakPower: 75.15 },
  });
});

test("readers see the facts without the button", async ({ page }) => {
  const { section } = await openPage(page, undefined, INFO, "read");
  await expect(section).toContainText("75,15 kWp");
  await expect(section.getByRole("button", { name: "Übernehmen" })).toHaveCount(0);
});

test("no section before the first import", async ({ page }) => {
  const { section } = await openPage(page, undefined, null);
  await expect(page.getByRole("heading", { name: "Schule" })).toBeVisible();
  await expect(section).toHaveCount(0);
});
