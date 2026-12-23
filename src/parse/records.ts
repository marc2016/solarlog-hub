import type { DateTime } from "luxon";
import type { InverterData, StringValues } from "../model.ts";
import { parseRecordDate, parseRecordTime } from "./time.ts";

const MIN_PREFIX = "m[mi++]=";
const DAY_PREFIX = "da[dx++]=";

/** Empty -> 0, otherwise a number; NaN for garbage. */
function num(text: string | undefined): number {
  const t = (text ?? "").trim();
  return t === "" ? 0 : Number(t);
}

/**
 * Parses minute (`m[mi++]="..."`) and day (`da[dx++]="..."`) record lines into
 * the given inverters (ordered by their position in the record line).
 */
export class RecordParser {
  constructor(
    private readonly inverters: InverterData[],
    private readonly zone: string,
  ) {}

  parseText(text: string): void {
    for (const line of text.split(/\r?\n/)) this.parseLine(line);
  }

  parseLine(line: string): void {
    let kind: "min" | "day";
    if (line.startsWith(MIN_PREFIX)) kind = "min";
    else if (line.startsWith(DAY_PREFIX)) kind = "day";
    else return;

    const record =
      line
        .split("=")[1]
        ?.trim()
        .replace(/^"+|"+$/g, "") ?? "";
    const parts = record.split("|");
    if (parts.length - 1 > this.inverters.length) return;

    const time =
      kind === "min" ? parseRecordTime(parts[0]!, this.zone) : parseRecordDate(parts[0]!, this.zone);
    if (!time) return;

    for (let i = 1; i < parts.length; i++) {
      const inverter = this.inverters[i - 1]!;
      const values = parts[i]!.split(";");
      if (kind === "min") this.minuteSegment(inverter, time, values);
      else this.daySegment(inverter, time, values);
    }
  }

  /** Layout for n strings: Pac; Pdc x n; Eday; Udc x n; [temperature] */
  private minuteSegment(inverter: InverterData, time: DateTime, values: string[]): void {
    const n = inverter.info.strings.length;
    if (values.length !== 2 * n + 3 && values.length !== 2 * n + 2) return;
    const pac = num(values[0]);
    const eday = num(values[n + 1]);
    const temperature = values.length > 2 * n + 2 ? Math.trunc(num(values[2 * n + 2])) : 0;
    const strings: StringValues[] = [];
    for (let s = 0; s < n; s++) {
      strings.push({ time, pdc: num(values[1 + s]), udc: num(values[n + 2 + s]) });
    }
    const all = [pac, eday, temperature, ...strings.flatMap((s) => [s.pdc, s.udc])];
    if (all.some((v) => !Number.isFinite(v))) return;
    inverter.addMinute({ time, pac, eday, temperature }, strings);
  }

  private daySegment(inverter: InverterData, time: DateTime, values: string[]): void {
    if (values.length < 2) return;
    const eday = num(values[0]);
    const pacMax = num(values[1]);
    if (!Number.isFinite(eday) || !Number.isFinite(pacMax)) return;
    inverter.addDay({ time, eday, pacMax });
  }
}
