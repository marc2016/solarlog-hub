import { DateTime } from "luxon";
import { describe, expect, test } from "vitest";
import { computeCoverage } from "../src/coverage.ts";

const Z = "Europe/Berlin";
const at = (local: string) => DateTime.fromISO(local, { zone: Z });

/** Coverage from days with their recorded local hours, e.g. { "2024-05-01": [8, 9, 10] }. */
function coverage(days: Record<string, number[]>, today: string, yieldDays: string[] = []) {
  const hours = Object.entries(days).flatMap(([day, hs]) =>
    hs.map((h) => at(`${day}T${String(h).padStart(2, "0")}:00`)),
  );
  return computeCoverage(
    { firstRecord: hours[0] ?? null, lastRecord: hours.at(-1) ?? null, hours, yieldDays },
    today,
    Z,
  );
}
const DAY = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17];

describe("computeCoverage", () => {
  test("nothing stored", () => {
    expect(coverage({}, "2024-05-06")).toEqual({
      firstRecord: null,
      lastRecord: null,
      firstYield: null,
      since: null,
      total: { days: 0, recorded: 0, interrupted: 0, yieldOnly: 0, missing: 0 },
      months: [],
      gaps: [],
      interruptions: [],
    });
  });

  test("nights are no gaps and today is not judged", () => {
    const c = coverage({ "2024-05-04": DAY, "2024-05-05": DAY, "2024-05-06": [8] }, "2024-05-06");
    expect(c.total).toEqual({ days: 2, recorded: 2, interrupted: 0, yieldOnly: 0, missing: 0 });
    expect(c.gaps).toEqual([]);
    expect(c.interruptions).toEqual([]);
  });

  test("the first data arrived today", () => {
    const c = coverage({ "2024-05-06": DAY }, "2024-05-06");
    expect(c.since).toBe("2024-05-06");
    expect(c.total.days).toBe(0);
  });

  test("missing days are one range", () => {
    const c = coverage({ "2024-05-01": DAY, "2024-05-05": DAY }, "2024-05-06");
    expect(c.gaps).toEqual([{ from: "2024-05-02", to: "2024-05-04", days: 3, kind: "missing" }]);
    expect(c.total).toMatchObject({ days: 5, recorded: 2, missing: 3 });
  });

  test("days after the last record are missing", () => {
    const c = coverage({ "2024-05-01": DAY }, "2024-05-05");
    expect(c.gaps).toEqual([{ from: "2024-05-02", to: "2024-05-04", days: 3, kind: "missing" }]);
  });

  test("days with only a daily yield are told apart, newest range first", () => {
    const c = coverage({ "2024-05-04": DAY }, "2024-05-05", ["2024-04-29", "2024-04-30", "2024-05-02"]);
    expect(c.since).toBe("2024-04-29");
    expect(c.gaps).toEqual([
      { from: "2024-05-03", to: "2024-05-03", days: 1, kind: "missing" },
      { from: "2024-05-02", to: "2024-05-02", days: 1, kind: "yieldOnly" },
      { from: "2024-05-01", to: "2024-05-01", days: 1, kind: "missing" },
      { from: "2024-04-29", to: "2024-04-30", days: 2, kind: "yieldOnly" },
    ]);
    expect(c.months).toEqual([
      { month: "2024-04", days: 2, recorded: 0, interrupted: 0, yieldOnly: 2, missing: 0 },
      { month: "2024-05", days: 4, recorded: 1, interrupted: 0, yieldOnly: 1, missing: 2 },
    ]);
  });

  test("interruptions of two full hours and more, in any order of the hours", () => {
    const c = coverage({ "2024-05-01": [14, 15, 8, 9, 10], "2024-05-02": [8, 9, 11, 12] }, "2024-05-03");
    expect(c.interruptions).toEqual([{ from: "2024-05-01T09:00:00.000Z", to: "2024-05-01T12:00:00.000Z" }]);
    expect(c.total).toMatchObject({ recorded: 2, interrupted: 1, missing: 0 });
  });

  test("clock changes neither skip nor repeat a day", () => {
    const days = ["2024-03-30", "2024-03-31", "2024-04-01", "2024-10-26", "2024-10-27", "2024-10-28"];
    const c = coverage(Object.fromEntries(days.map((d) => [d, DAY])), "2024-10-29");
    expect(c.gaps).toEqual([{ from: "2024-04-02", to: "2024-10-25", days: 207, kind: "missing" }]);
    expect(c.total).toMatchObject({ days: 213, recorded: 6, interrupted: 0 });
  });

  test("an evening record belongs to the local day", () => {
    const c = coverage({ "2024-06-01": [23], "2024-06-02": [0, 1] }, "2024-06-03");
    expect(c.total).toMatchObject({ days: 2, recorded: 2 });
  });
});
