import { DateTime } from "luxon";

/** A year that lacks up to this many days (under 1 %) still counts as complete. */
const TOLERATED_DAYS_PER_YEAR = 3;

export interface PeriodYield {
  /** yyyy-MM or yyyy. */
  period: string;
  /** Sum of the stored daily yields in Wh. */
  energy: number;
  /** Days with a daily yield. */
  days: number;
  calendarDays: number;
  /** `running` is the current month or year, `partial` a past one with missing days. */
  state: "complete" | "partial" | "running";
}

/** Months and years with data, oldest first. */
export interface YieldHistory {
  years: PeriodYield[];
  months: PeriodYield[];
}

/** Sums daily yields (yyyy-MM-dd, Wh). `today` is yyyy-MM-dd in the same time zone. */
export function yieldHistory(yields: [string, number][], today: string): YieldHistory {
  const sum = (length: 4 | 7): PeriodYield[] => {
    const periods = new Map<string, { energy: number; days: number }>();
    for (const [day, energy] of yields) {
      const period = day.slice(0, length);
      const p = periods.get(period) ?? { energy: 0, days: 0 };
      periods.set(period, { energy: p.energy + energy, days: p.days + 1 });
    }
    return [...periods]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([period, p]) => {
        const start = DateTime.fromISO(length === 4 ? `${period}-01-01` : `${period}-01`, { zone: "utc" });
        const calendarDays = length === 4 ? start.daysInYear! : start.daysInMonth!;
        const tolerated = length === 4 ? TOLERATED_DAYS_PER_YEAR : 0;
        const state =
          period === today.slice(0, length)
            ? "running"
            : calendarDays - p.days > tolerated
              ? "partial"
              : "complete";
        return { period, ...p, calendarDays, state };
      });
  };
  return { years: sum(4), months: sum(7) };
}
