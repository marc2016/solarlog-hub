import { DateTime } from "luxon";
import type { Plant } from "./config/plant.ts";
import type { DailyYield } from "./live.ts";
import { valuePerKwh } from "./revenue.ts";

const PERIODS = {
  day: { heading: "Datum", file: "Tageswerte", length: 10, format: "yyyy-MM-dd" },
  month: { heading: "Monat", file: "Monatswerte", length: 7, format: "yyyy-MM" },
  year: { heading: "Jahr", file: "Jahreswerte", length: 4, format: "yyyy" },
} as const;
export type ExportPeriod = keyof typeof PERIODS;

export const isExportPeriod = (value: string | undefined): value is ExportPeriod =>
  value !== undefined && Object.hasOwn(PERIODS, value);

/** `year` is yyyy, or undefined for all years. */
export function exportFileName(name: string, period: ExportPeriod, year: string | undefined): string {
  // Not allowed in file names on Windows.
  const safe = name.replace(/[\\/:*?"<>|\p{Cc}]/gu, "-");
  return `${[safe, PERIODS[period].file, year].filter(Boolean).join("-")}.csv`;
}

/** Stored yields as a table for a German spreadsheet (specs/csv-export). */
export function yieldsCsv(
  yields: DailyYield,
  period: ExportPeriod,
  year: string | undefined,
  plant: Plant | undefined,
): string {
  const { heading, length, format } = PERIODS[period];
  const inYear = ([day]: [string, number]) => year === undefined || day.startsWith(year);
  const total = yields.total.filter(inYear);
  const sums = sumBy(total, length);
  const inverters = yields.series.length > 1 ? yields.series : [];
  const inverterSums = inverters.map((s) => sumBy(s.points.filter(inYear), length));
  const rate = valuePerKwh(plant);
  const counted = period !== "day";

  const rows = [
    [
      heading,
      "Ertrag (kWh)",
      ...inverters.map((s) => text(`${inverterName(s, inverters)} (kWh)`)),
      ...(rate === null ? [] : [plant?.selfConsumption ? "Erlös geschätzt (EUR)" : "Erlös (EUR)"]),
      ...(counted ? ["Gespeicherte Tage", "Kalendertage"] : []),
    ],
  ];
  const first = total[0]?.[0];
  const last = total.at(-1)?.[0];
  if (first !== undefined && last !== undefined) {
    // Counted in UTC: only the dates matter, and none is skipped at a clock change.
    let start = DateTime.fromISO(first, { zone: "utc" }).startOf(period);
    for (; start.toISODate()! <= last; start = start.plus({ [period]: 1 })) {
      const key = start.toFormat(format);
      const sum = sums.get(key);
      rows.push([
        key,
        kwh(sum?.energy),
        ...inverterSums.map((s) => kwh(s.get(key)?.energy)),
        ...(rate === null ? [] : [sum ? decimal((sum.energy / 1000) * rate, 2) : ""]),
        ...(counted
          ? [String(sum?.days ?? 0), String(period === "month" ? start.daysInMonth : start.daysInYear)]
          : []),
      ]);
    }
  }
  // Without the byte order mark Excel misreads umlauts.
  return `\uFEFF${rows.map((r) => `${r.join(";")}\r\n`).join("")}`;
}

/** Sums daily yields by the first `length` characters of the day. */
function sumBy(points: [string, number][], length: number): Map<string, { energy: number; days: number }> {
  const sums = new Map<string, { energy: number; days: number }>();
  for (const [day, energy] of points) {
    const key = day.slice(0, length);
    const s = sums.get(key) ?? { energy: 0, days: 0 };
    sums.set(key, { energy: s.energy + energy, days: s.days + 1 });
  }
  return sums;
}

const decimal = (value: number, digits: number) => value.toFixed(digits).replace(".", ",");
const kwh = (wh: number | undefined) => (wh === undefined ? "" : decimal(wh / 1000, 3));

/** The group is only needed where two inverters share a name. */
function inverterName(s: DailyYield["series"][number], all: DailyYield["series"]): string {
  const unique = all.filter((o) => o.inverter === s.inverter).length === 1;
  return unique ? s.inverter : `${s.group} ${s.inverter}`;
}

/** A cell with text from outside, which must not become a formula. */
function text(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
