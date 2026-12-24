import { DateTime } from "luxon";
import { describe, expect, test } from "vitest";
import { yieldHistory } from "../src/history.ts";
import { registerLiveRoutes } from "../src/http/routes/live.ts";
import { LiveData } from "../src/live.ts";
import { ReferenceData } from "../src/reference.ts";
import { importResult, startTestApp } from "./appHelpers.ts";
import { memoryConfig } from "./memoryDatabase.ts";

const Z = "Europe/Berlin";

/** 1 kWh for every day from `from` to `to`, except the days in `without`. */
function days(from: string, to: string, without: string[] = []): [string, number][] {
  const found: [string, number][] = [];
  let date = DateTime.fromISO(from, { zone: "utc" });
  for (let day = from; day <= to; date = date.plus({ days: 1 }), day = date.toISODate()!)
    if (!without.includes(day)) found.push([day, 1000]);
  return found;
}
const find = (list: { period: string }[], period: string) => list.find((p) => p.period === period);

describe("yieldHistory", () => {
  test("nothing stored", () => {
    expect(yieldHistory([], "2026-12-24")).toEqual({ years: [], months: [] });
  });

  test("a plant that stopped in January", () => {
    const { years, months } = yieldHistory(days("2025-01-01", "2026-01-23"), "2026-12-24");
    expect(years).toEqual([
      { period: "2025", energy: 365_000, days: 365, calendarDays: 365, state: "complete" },
      { period: "2026", energy: 23_000, days: 23, calendarDays: 365, state: "running" },
    ]);
    expect(months).toHaveLength(13);
    expect(months.at(-1)).toEqual({
      period: "2026-01",
      energy: 23_000,
      days: 23,
      calendarDays: 31,
      state: "partial",
    });
  });

  test("the current month and year are running, also on their last day", () => {
    const { years, months } = yieldHistory(days("2026-01-01", "2026-12-31"), "2026-12-31");
    expect(years[0]).toMatchObject({ days: 365, state: "running" });
    expect(months.at(-1)).toMatchObject({ days: 31, state: "running" });
    expect(months.at(-2)).toMatchObject({ days: 30, state: "complete" });
  });

  test("a lost day marks the month, but not the year", () => {
    const { years, months } = yieldHistory(days("2024-01-01", "2024-12-31", ["2024-05-05"]), "2026-12-24");
    expect(find(months, "2024-05")).toMatchObject({ days: 30, calendarDays: 31, state: "partial" });
    expect(find(months, "2024-02")).toMatchObject({ days: 29, calendarDays: 29, state: "complete" });
    expect(years[0]).toMatchObject({ days: 365, calendarDays: 366, state: "complete" });
  });

  test("a year lacks at most three days", () => {
    const lost = ["2025-05-05", "2025-05-06", "2025-05-07"];
    const year = (without: string[]) =>
      yieldHistory(days("2025-01-01", "2025-12-31", without), "2026-12-24").years[0]!.state;
    expect(year(lost)).toBe("complete");
    expect(year([...lost, "2025-05-08"])).toBe("partial");
  });
});

test("GET /api/installations/:id/history sums the inverters per local day", async () => {
  const live = new LiveData(Z, 60_000, () => DateTime.fromISO("2024-07-02T12:00:00", { zone: Z }));
  const t = await startTestApp(
    async () => importResult(),
    (app, store) => registerLiveRoutes(app, store, live, new ReferenceData(Z)),
  );
  try {
    const { db, config } = memoryConfig("m");
    await t.store.createDatabase(config);
    const source = { type: "local", directory: "/d" };
    const { id } = await t.store.createInstallation({ name: "Dach", enabled: false, source });
    const day = (inverter: string, date: string, value: number) => ({
      measurement: "solarlog_day",
      tags: { system: "Dach", inverter, group: "g" },
      time: DateTime.fromISO(date, { zone: Z }).toUTC().toISO()!,
      fields: { Eday: { type: "float" as const, value }, PacMax: { type: "float" as const, value: 0 } },
    });
    // Local midnight of 1 July is still June in UTC.
    await db.write([day("WR 1", "2024-07-01", 5000), day("WR 2", "2024-07-01", 3000)]);
    expect((await t.api({ url: `/api/installations/${id}/history` })).json()).toEqual({
      years: [{ period: "2024", energy: 8000, days: 1, calendarDays: 366, state: "running" }],
      months: [{ period: "2024-07", energy: 8000, days: 1, calendarDays: 31, state: "running" }],
    });
    expect((await t.api({ url: "/api/installations/nope/history" })).statusCode).toBe(404);
  } finally {
    await t.close();
  }
});
