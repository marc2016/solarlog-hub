import { DateTime } from "luxon";
import { describe, expect, test } from "vitest";
import { exportFileName, yieldsCsv } from "../src/export.ts";
import { registerLiveRoutes } from "../src/http/routes/live.ts";
import { LiveData, type DailyYield } from "../src/live.ts";
import { ReferenceData } from "../src/reference.ts";
import { importResult, startTestApp } from "./appHelpers.ts";
import { memoryConfig } from "./memoryDatabase.ts";

const Z = "Europe/Berlin";

const one = (total: [string, number][]): DailyYield => ({
  days: 0,
  total,
  series: [{ inverter: "WR 1", group: "g", points: total }],
});
/** Rows without byte order mark and line ends. */
const lines = (csv: string) =>
  csv
    .replace(/^\uFEFF/, "")
    .split("\r\n")
    .slice(0, -1);

describe("yieldsCsv", () => {
  const july = one([
    ["2024-07-01", 8000],
    ["2024-07-03", 1234],
  ]);

  test("a lost day has a row without a yield", () => {
    expect(yieldsCsv(july, "day", undefined, undefined)).toBe(
      "\uFEFFDatum;Ertrag (kWh)\r\n2024-07-01;8,000\r\n2024-07-02;\r\n2024-07-03;1,234\r\n",
    );
    expect(lines(yieldsCsv(july, "month", undefined, undefined))).toEqual([
      "Monat;Ertrag (kWh);Gespeicherte Tage;Kalendertage",
      "2024-07;9,234;2;31",
    ]);
  });

  test("months and years without data in between, and a single year", () => {
    const data = one([
      ["2023-12-31", 1000],
      ["2025-01-31", 2000],
      ["2025-03-01", 3000],
    ]);
    expect(lines(yieldsCsv(data, "year", undefined, undefined)).slice(1)).toEqual([
      "2023;1,000;1;365",
      "2024;;0;366",
      "2025;5,000;2;365",
    ]);
    expect(lines(yieldsCsv(data, "month", "2025", undefined)).slice(1)).toEqual([
      "2025-01;2,000;1;31",
      "2025-02;;0;28",
      "2025-03;3,000;1;31",
    ]);
  });

  test("no day is lost or doubled at the clock changes", () => {
    const data = one([
      ["2024-01-01", 1],
      ["2024-12-31", 1],
    ]);
    const days = lines(yieldsCsv(data, "day", undefined, undefined)).slice(1);
    expect(new Set(days.map((l) => l.split(";")[0])).size).toBe(366);
    expect(days).toHaveLength(366);
  });

  test("revenue with and without self-consumption", () => {
    const data = one([["2024-07-01", 250_000]]);
    expect(lines(yieldsCsv(data, "month", undefined, { feedInTariff: 10 }))).toEqual([
      "Monat;Ertrag (kWh);Erlös (EUR);Gespeicherte Tage;Kalendertage",
      "2024-07;250,000;25,00;1;31",
    ]);
    const plant = { feedInTariff: 10, electricityPrice: 30, selfConsumption: 50 };
    expect(lines(yieldsCsv(data, "day", undefined, plant))).toEqual([
      "Datum;Ertrag (kWh);Erlös geschätzt (EUR)",
      "2024-07-01;250,000;50,00",
    ]);
  });

  test("inverter names are neither formulas nor extra columns", () => {
    const series = ["=1+1", 'A;"B"', "WR", "WR"].map((inverter, i) => ({
      inverter,
      group: `g${i}`,
      points: [["2024-07-01", 1000]] as [string, number][],
    }));
    const [head] = lines(yieldsCsv({ days: 0, total: [["2024-07-01", 4000]], series }, "day", undefined, {}));
    expect(head).toBe(`Datum;Ertrag (kWh);'=1+1 (kWh);"A;""B"" (kWh)";g2 WR (kWh);g3 WR (kWh)`);
  });

  test("nothing stored", () => {
    expect(lines(yieldsCsv(one([]), "day", undefined, undefined))).toEqual(["Datum;Ertrag (kWh)"]);
  });
});

test("file name", () => {
  expect(exportFileName("Dach", "month", "2025")).toBe("Dach-Monatswerte-2025.csv");
  expect(exportFileName("Süd/Ost: 1", "day", undefined)).toBe("Süd-Ost- 1-Tageswerte.csv");
});

test("GET /api/installations/:id/export", async () => {
  const live = new LiveData(Z, 60_000, () => DateTime.fromISO("2024-07-02T12:00:00", { zone: Z }));
  const t = await startTestApp(
    async () => importResult(),
    (app, store) => registerLiveRoutes(app, store, live, new ReferenceData(Z)),
  );
  try {
    const { db, config } = memoryConfig("m");
    await t.store.createDatabase(config);
    const source = { type: "local", directory: "/d" };
    const { id } = await t.store.createInstallation({ name: "Süd (alt)", enabled: false, source });
    const day = (inverter: string, date: string, value: number) => ({
      measurement: "solarlog_day",
      tags: { system: "Süd (alt)", inverter, group: "g" },
      time: DateTime.fromISO(date, { zone: Z }).toUTC().toISO()!,
      fields: { Eday: { type: "float" as const, value }, PacMax: { type: "float" as const, value: 0 } },
    });
    // Local midnight of 1 July is still June in UTC.
    await db.write([day("WR 1", "2024-07-01", 5000), day("WR 2", "2024-07-01", 3000)]);
    const url = `/api/installations/${id}/export`;
    const res = await t.api({ url: `${url}?period=day&year=2024` });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toBe(
      "attachment; filename*=UTF-8''S%C3%BCd%20%28alt%29-Tageswerte-2024.csv",
    );
    expect(lines(res.payload)).toEqual([
      "Datum;Ertrag (kWh);WR 1 (kWh);WR 2 (kWh)",
      "2024-07-01;8,000;5,000;3,000",
    ]);
    for (const query of ["", "?period=week", "?period=toString", "?period=day&year=24"])
      expect((await t.api({ url: url + query })).statusCode).toBe(400);
    expect((await t.api({ url: "/api/installations/nope/export?period=day" })).statusCode).toBe(404);
    expect((await t.app.inject({ url: `${url}?period=day` })).statusCode).toBe(401);
  } finally {
    await t.close();
  }
});
