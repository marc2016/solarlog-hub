import { type Page, test } from "@playwright/test";
import { allDrivers } from "../src/database/registry.ts";
import { FakeApi } from "./fakeApi.ts";

// Not a test: writes docs/ui-*.png with made-up plants on a fixed summer day.
const DAY = "2026-06-21";
const NOW = new Date(`${DAY}T13:30:00+02:00`);
/** What the browser takes for the current time, shortly after the last import. */
const CLOCK = new Date(NOW.getTime() + 20_000);
const MINUTE = 60_000;
const START = new Date(`${DAY}T05:30:00+02:00`).getTime();
const DAY_LENGTH = 16 * 60 * MINUTE;

/** Power of one inverter in W: a sine over the day with a few clouds. */
const power = (time: number, peak: number) => {
  const x = (time - START) / DAY_LENGTH;
  const clouds = 1 - 0.06 * (1 + Math.sin(x * 71)) * Math.abs(Math.sin(x * 23));
  return Math.max(0, Math.round(peak * Math.sin(Math.PI * x) ** 1.4 * clouds));
};

const iso = (time: number) => new Date(time).toISOString();

function addPlant(api: FakeApi, name: string, host: string, inverters: { group: string; peak: number }[]) {
  const inst = api.addInstallation({
    name,
    source: { type: "ftp", host, port: 21, username: "solarlog", directory: "/", passwordSet: true },
  });
  const times: number[] = [];
  for (let t = START; t <= NOW.getTime(); t += 10 * MINUTE) times.push(t);
  const series = inverters.map(({ group, peak }, i) => ({
    inverter: `WR ${i + 1}`,
    group,
    points: times.map((t) => [iso(t), power(t, peak)] as [string, number]),
  }));
  const eday = series.map((s) => Math.round(s.points.reduce((sum, [, w]) => sum + w / 6, 0)));
  const today = eday.reduce((a, b) => a + b, 0);
  api.live[inst.id] = {
    dataTime: iso(NOW.getTime()),
    lastRecordAt: iso(NOW.getTime()),
    totalPac: series.reduce((sum, s) => sum + s.points.at(-1)![1], 0),
    totalEday: today,
    inverters: series.map((s, i) => ({
      inverter: s.inverter,
      group: s.group,
      time: iso(NOW.getTime()),
      pac: s.points.at(-1)![1],
      eday: eday[i],
      temperature: 41 + i * 2,
    })),
  };
  api.power[`${inst.id}|${DAY}`] = { date: DAY, series };
  // Two strings per inverter; a chimney shades the last one in the morning.
  api.strings[inst.id] = {
    date: DAY,
    series: series.flatMap((s, i) =>
      [0.56, 0.44].map((share, k) => ({
        inverter: s.inverter,
        group: s.group,
        string: `String ${k + 1}`,
        points: s.points.map(([t, w], n) => {
          const shaded = i === series.length - 1 && k === 1 && n > 12 && n < 24;
          const voltage = w === 0 ? 0 : (k === 0 ? 540 : 430) - i * 25 - w / 150 + 6 * Math.sin(n * 0.7);
          return [t, w * share * 1.04 * (shaded ? 0.45 : 1), voltage * (shaded ? 0.86 : 1)];
        }),
      })),
    ),
  };
  api.yieldData[inst.id] = {
    days: 30,
    total: Array.from({ length: 30 }, (_, i) => {
      const date = iso(NOW.getTime() - (29 - i) * 24 * 60 * MINUTE).slice(0, 10);
      const weather = 0.72 + 0.28 * Math.sin(i * 1.7) * Math.cos(i * 0.6);
      return [date, i === 29 ? today : Math.round(today * 1.75 * weather)];
    }),
    series: [],
  };
  const kwh = today / 1000;
  inst.plant = { feedInTariff: 8.11, cost: 14_900, commissionedOn: "2021-04-12", peakPower: 9.8 };
  Object.assign(inst.plant, {
    latitude: 51.34,
    longitude: 9.48,
    ...(inverters.length > 1
      ? {
          roofs: [
            { peakPower: 5.6, tilt: 35, azimuth: 0 },
            { peakPower: 4.2, tilt: 35, azimuth: 90 },
          ],
        }
      : { tilt: 35, azimuth: 30 }),
  });
  const peak = inverters.reduce((sum, i) => sum + i.peak, 0);
  const expected: [string, number][] = [];
  for (let t = START; t <= START + DAY_LENGTH; t += 10 * MINUTE)
    expected.push([iso(t), Math.max(0, peak * 0.97 * Math.sin((Math.PI * (t - START)) / DAY_LENGTH) ** 1.4)]);
  const energy = expected.reduce((sum, [, w]) => sum + w / 6, 0);
  api.forecast[inst.id] = {
    days: [
      { date: DAY, energy },
      { date: "2026-06-22", energy: energy * 0.62 },
    ],
    power: expected,
  };
  const midnight = new Date(`${DAY}T00:00:00+02:00`).getTime();
  api.weather[inst.id] = {
    date: DAY,
    hours: Array.from({ length: 24 }, (_, h) => {
      const x = (midnight + h * 60 * MINUTE - START) / DAY_LENGTH;
      const sun = x > 0 && x < 1 ? Math.sin(Math.PI * x) : 0;
      return {
        time: iso(midnight + h * 60 * MINUTE),
        cloudCover: Math.round(22 + 16 * Math.sin(h * 0.9)),
        directRadiation: Math.round(610 * sun ** 1.5),
        diffuseRadiation: Math.round(170 * sun),
      };
    }),
    storeError: null,
  };
  const wave = (i: number, phase: number) => 0.72 + 0.28 * Math.sin(i * 1.7 + phase) * Math.cos(i * 0.6);
  const values = (factor: number, phase = 0) => Array.from({ length: 30 }, (_, i) => factor * wave(i, phase));
  api.comparison[inst.id] = {
    days: Array.from({ length: 30 }, (_, i) => iso(NOW.getTime() - (30 - i) * 24 * 60 * MINUTE).slice(0, 10)),
    plants: [
      { id: inst.id, name, observed: false, values: values(6.6) },
      { id: "x", name: "Nachbar", observed: true, values: values(6.1, 0.25) },
    ],
    expected: values(6.9, 0.1),
    share: 0.96,
    normal: 4.87,
    errors: [],
  };
  const years = [2021, 2022, 2023, 2024, 2025, 2026];
  const months = years
    .flatMap((year) =>
      Array.from({ length: 12 }, (_, m) => {
        const month = `${year}-${String(m + 1).padStart(2, "0")}`;
        const days = month === "2021-04" ? 19 : month === "2026-06" ? 20 : new Date(year, m + 1, 0).getDate();
        const missing = month === "2023-11" ? 5 : month === "2024-08" ? 2 : 0;
        return { month, days, recorded: days - missing, interrupted: 0, yieldOnly: 0, missing };
      }),
    )
    .filter(({ month }) => month >= "2021-04" && month <= "2026-06");
  const allDays = months.reduce((sum, m) => sum + m.days, 0);
  api.coverage[inst.id] = {
    firstRecord: "2021-04-12T09:40:00Z",
    lastRecord: iso(NOW.getTime()),
    firstYield: "2021-04-12",
    since: "2021-04-12",
    total: { days: allDays, recorded: allDays - 7, interrupted: 0, yieldOnly: 0, missing: 7 },
    months,
    gaps: [
      { from: "2024-08-03", to: "2024-08-04", days: 2, kind: "missing" },
      { from: "2023-11-14", to: "2023-11-18", days: 5, kind: "missing" },
    ],
    interruptions: [],
  };
  const daily = [0.8, 1.6, 2.9, 4.2, 4.9, 5.2, 5.1, 4.5, 3.4, 2.1, 1.0, 0.6];
  const history = months.map(({ month, days, missing }) => {
    const [year, m] = month.split("-").map(Number) as [number, number];
    const stored = month === "2026-06" ? 21 : days - missing;
    const calendarDays = new Date(year, m, 0).getDate();
    const weather = 0.96 + 0.13 * Math.sin(year * 2.3 + m * 1.9);
    const state = month === "2026-06" ? "running" : stored < calendarDays ? "partial" : "complete";
    const energy = Math.round(((peak * stored * daily[m - 1]!) / 1.15) * weather);
    return { period: month, energy, days: stored, calendarDays, state };
  });
  api.history[inst.id] = {
    months: history,
    years: years.map((year) => {
      const own = history.filter((m) => m.period.startsWith(String(year)));
      const days = own.reduce((sum, m) => sum + m.days, 0);
      const calendarDays = year === 2024 ? 366 : 365;
      const state = year === 2026 ? "running" : calendarDays - days > 3 ? "partial" : "complete";
      return {
        period: String(year),
        energy: own.reduce((sum, m) => sum + m.energy, 0),
        days,
        calendarDays,
        state,
      };
    }),
  };
  api.revenue[inst.id] = {
    today: kwh * 0.0811,
    month: kwh * 1.7 * 20 * 0.0811,
    year: kwh * 1.2 * 165 * 0.0811,
    total: 47_300 * 0.0811,
    since: "2021-04-12",
    incomplete: false,
    estimated: false,
    payback: { cost: 14_900, share: (47_300 * 0.0811) / 14_900, expectedOn: "2041-05-20" },
  };
  Object.assign(api.status[inst.id] as object, {
    lastSuccessAt: iso(NOW.getTime()),
    nextRunAt: iso(NOW.getTime() + 10 * MINUTE),
    lastRun: {
      startedAt: iso(NOW.getTime() - 4000),
      finishedAt: iso(NOW.getTime()),
      result: "success",
      error: null,
      filesRead: 2,
      pointsWritten: 12,
      lastRecordAt: iso(NOW.getTime()),
      databases: [],
    },
  });
  return inst;
}

async function setup(page: Page) {
  const api = new FakeApi();
  api.on("GET /api/database-types", () =>
    allDrivers().map(({ type, label, fields }) => ({ type, label, fields })),
  );
  api.on("POST /api/databases/test", () => ({ ok: true, message: "Verbunden – Bucket beschreibbar" }));
  const roof = addPlant(api, "Hausdach", "192.168.1.10", [
    { group: "Süd", peak: 5200 },
    { group: "West", peak: 3900 },
  ]);
  addPlant(api, "Scheune", "192.168.1.11", [{ group: "Süd", peak: 14_500 }]);
  const neighbour = addPlant(api, "Nachbar", "", [{ group: "Ost", peak: 6800 }]);
  neighbour.observed = true;
  neighbour.source = { type: "http", url: "http://pv.example/" };
  const own = api.installations.filter((i) => !i.observed);
  const sum = (value: (id: string) => number) => own.reduce((s, i) => s + value(i.id), 0);
  const live = (id: string) => api.live[id] as { totalPac: number; totalEday: number };
  const today = sum((id) => live(id).totalEday);
  const month = sum((id) =>
    (api.yieldData[id] as { total: [string, number][] }).total
      .filter(([day]) => day.startsWith(DAY.slice(0, 7)))
      .reduce((s, [, wh]) => s + wh, 0),
  );
  const year = sum((id) => (api.history[id] as { years: { energy: number }[] }).years.at(-1)!.energy);
  api.totals = {
    installations: own.length,
    power: sum((id) => live(id).totalPac),
    energy: { today, month, year },
    revenue: {
      today: today * 0.0000811,
      month: month * 0.0000811,
      year: year * 0.0000811,
      installations: own.length,
      estimated: false,
    },
    withoutToday: [],
    failed: [],
  };
  await page.clock.setFixedTime(CLOCK);
  await api.install(page);
  return roof;
}

const file = (name: string) => `docs/ui-${name}.png`;

test("overview", async ({ page }) => {
  await setup(page);
  await page.goto("/");
  await page.getByText("Nachbar", { exact: true }).waitFor();
  await page.screenshot({ path: file("overview"), fullPage: true });
});

test("installation", async ({ page }) => {
  const roof = await setup(page);
  await page.goto(`/installations/${roof.id}`);
  await page.locator("canvas").nth(3).waitFor();
  await page.screenshot({ path: file("detail"), fullPage: true });
});

test("edit an installation", async ({ page }) => {
  const roof = await setup(page);
  await page.goto(`/installations/${roof.id}`);
  await page.getByRole("link", { name: "Bearbeiten" }).click();
  await page.getByLabel("Name", { exact: true }).waitFor();
  await page.screenshot({ path: file("installation-form"), fullPage: true });
});

test("database", async ({ page }) => {
  await setup(page);
  await page.goto("/databases");
  await page.getByTestId("db-InfluxDB").getByRole("link", { name: "InfluxDB" }).click();
  await page.getByRole("button", { name: "Verbindung testen" }).click();
  await page.getByText("Verbunden – Bucket beschreibbar").waitFor();
  await page.screenshot({ path: file("database"), fullPage: true });
});

test("warnings", async ({ page }) => {
  const api = new FakeApi();
  api.alerts.alerts = [
    {
      installationId: "id-1",
      installation: "Hausdach",
      kind: "inverter",
      text: "Wechselrichter WR 2 liefert nichts, während die anderen Strom erzeugen.",
      since: iso(NOW.getTime() - 40 * MINUTE),
    },
  ];
  api.notifications = {
    email: {
      enabled: true,
      monthlyReport: true,
      host: "smtp.example.org",
      port: 587,
      security: "starttls",
      username: "hub@example.org",
      passwordSet: true,
      from: "hub@example.org",
      to: ["ich@example.org", "du@example.org"],
    },
    pushover: { enabled: true, tokenSet: true, userKeySet: true },
  };
  await page.clock.setFixedTime(CLOCK);
  await api.install(page);
  await page.goto("/alerts");
  await page.getByLabel("Absender").waitFor();
  await page.screenshot({ path: file("alerts"), fullPage: true });
});

test("phone", async ({ page }) => {
  const roof = await setup(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/installations/${roof.id}`);
  await page.locator("canvas").first().waitFor();
  await page.screenshot({ path: file("phone") });
});
