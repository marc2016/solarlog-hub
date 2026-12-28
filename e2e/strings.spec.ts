import { expect, test } from "@playwright/test";
import { FakeApi, todayBerlin } from "./fakeApi.ts";

function withStrings(api: FakeApi, inverters: number, strings: number) {
  const inst = api.addInstallation({ name: "Hausdach" });
  const date = todayBerlin();
  api.strings[inst.id] = {
    date,
    series: Array.from({ length: inverters * strings }, (_, i) => ({
      inverter: `WR ${String(Math.floor(i / strings) + 1).padStart(2, "0")}`,
      group: "nogroup",
      string: `String ${(i % strings) + 1}`,
      points: [9, 10, 11].map((h) => [
        `${date}T${String(h).padStart(2, "0")}:00:00.000Z`,
        1000 + i * 100,
        400 + i,
      ]),
    })),
  };
  return inst;
}

test("power and voltage per string", async ({ page }) => {
  const api = new FakeApi();
  const inst = withStrings(api, 2, 2);
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  const section = page.getByRole("region", { name: /^Strings am/ });
  await expect(section.getByRole("img", { name: /^Leistung je String/ })).toBeVisible();
  await expect(section.getByRole("img", { name: /^Spannung je String/ })).toBeVisible();
  await expect(section.locator(".legend").first().locator("span")).toHaveText([
    "WR 01, String 1",
    "WR 01, String 2",
    "WR 02, String 1",
    "WR 02, String 2",
  ]);
  await expect(section.getByRole("combobox")).toHaveCount(0);
  await section.getByText("Strings als Tabelle anzeigen").click();
  await expect(section.getByRole("cell", { name: "1,30 kW · 403 V" }).first()).toBeVisible();
});

test("more strings than colours: the others are one selection away", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const api = new FakeApi();
  const inst = withStrings(api, 10, 1);
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  const section = page.getByRole("region", { name: /^Strings am/ });
  const legend = section.locator(".legend").first().locator("span");
  await expect(legend).toHaveCount(8);
  await section.getByLabel("Wechselrichter der Strings").selectOption("WR 09 bis WR 10");
  await expect(legend).toHaveText(["WR 09", "WR 10"]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("no values per string on another day", async ({ page }) => {
  const api = new FakeApi();
  const inst = withStrings(api, 1, 2);
  const filled = api.strings[inst.id];
  api.on(`GET /api/installations/${inst.id}/strings`, (route) =>
    route.request().url().includes("2024-06-21") ? { date: "2024-06-21", series: [] } : filled,
  );
  await api.install(page);
  await page.goto(`/installations/${inst.id}`);
  const section = page.getByRole("region", { name: /^Strings am/ });
  await expect(section.locator("canvas")).toHaveCount(2);
  await section.getByLabel("Datum der Strings").fill("2024-06-21");
  await expect(section.getByText("Keine Werte je String für diesen Tag")).toBeVisible();
  await expect(section.locator("canvas")).toHaveCount(0);
});
