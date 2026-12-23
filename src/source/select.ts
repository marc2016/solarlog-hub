import { DateTime } from "luxon";
import { localDay } from "../parse/time.ts";

const MINUTE_FILE = /^min(\d{6})\.js$/;

export interface FileSelection {
  /** minYYMMDD.js files from the last stored day on, oldest first. */
  minuteFiles: string[];
  /** days*.js: daily yields of past days and today, always read. */
  historyFiles: string[];
  /** min_day.js: today's minute records, always read. */
  todayFiles: string[];
}

export function selectFiles(names: string[], lastRecord: DateTime, zone: string): FileSelection {
  const firstDay = localDay(lastRecord, zone);
  const minutes: { name: string; day: string }[] = [];
  for (const name of names) {
    const m = MINUTE_FILE.exec(name);
    if (!m) continue;
    const date = DateTime.fromFormat(m[1]!, "yyMMdd", { zone });
    if (!date.isValid) continue;
    const day = date.toISODate()!;
    if (day >= firstDay) minutes.push({ name, day });
  }
  minutes.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  return {
    minuteFiles: minutes.map((m) => m.name),
    historyFiles: names.filter((n) => /^days.*\.js$/.test(n)).sort(),
    todayFiles: names.filter((n) => n === "min_day.js"),
  };
}
