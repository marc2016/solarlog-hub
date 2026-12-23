import { DateTime } from "luxon";
import { describe, expect, test } from "vitest";
import type { InverterInfo, PointData } from "../src/model.ts";
import { DataCollection } from "../src/parse/collect.ts";

const Z = "Europe/Berlin";
const LAST = DateTime.fromISO("2021-03-01T14:00", { zone: Z });

function info(index: number, strings = ["String 1"]): InverterInfo {
  return { index, name: `WR 0${index + 1}`, type: "T", power: 1, group: "nogroup", strings };
}
function collect(lines: string[], infos = [info(0), info(1)], last = LAST): DataCollection {
  const c = new DataCollection(infos, Z, last);
  c.addFile(lines.join("\r\n"));
  return c;
}
const byMeasurement = (points: PointData[], m: string) => points.filter((p) => p.measurement === m);
const fields = (p: PointData | undefined) =>
  p ? Object.fromEntries(Object.entries(p.fields).map(([k, v]) => [k, v.value])) : undefined;

describe("minute records", () => {
  test("one string with temperature", () => {
    const points = collect(['m[mi++]="01.03.21 23:55:00|10;20;50214;30;21"']).points("S");
    const [min] = byMeasurement(points, "solarlog_min");
    expect(min!.time).toBe("2021-03-01T22:55:00Z");
    expect(min!.fields).toEqual({
      Eday: { type: "float", value: 50214 },
      Pac: { type: "float", value: 10 },
      temperature: { type: "int", value: 21 },
    });
    const [str] = byMeasurement(points, "solarlog_min_strings");
    expect(str!.tags).toEqual({ group: "nogroup", inverter: "WR 01", system: "S", string: "String 1" });
    expect(fields(str)).toEqual({ Pdc: 20, Udc: 30 });
  });

  test("without temperature", () => {
    const [min] = byMeasurement(
      collect(['m[mi++]="01.03.21 23:55:00|0;0;23197;0"']).points("S"),
      "solarlog_min",
    );
    expect(fields(min)).toEqual({ Eday: 23197, Pac: 0, temperature: 0 });
  });

  test("two strings", () => {
    const c = collect(
      ['m[mi++]="01.03.21 12:00:00|500;240;260;9000;610;620;35"'],
      [info(0, ["Ost", "West"])],
    );
    const points = c.points("S");
    expect(fields(byMeasurement(points, "solarlog_min")[0])).toEqual({
      Eday: 9000,
      Pac: 500,
      temperature: 35,
    });
    const strings = byMeasurement(points, "solarlog_min_strings");
    expect(strings.map((s) => [s.tags.string, fields(s)])).toEqual([
      ["Ost", { Pdc: 240, Udc: 610 }],
      ["West", { Pdc: 260, Udc: 620 }],
    ]);
  });

  test("empty values become 0", () => {
    const [min] = byMeasurement(
      collect(['m[mi++]="01.03.21 12:00:00|;5;100;300;"']).points("S"),
      "solarlog_min",
    );
    expect(fields(min)).toEqual({ Eday: 100, Pac: 0, temperature: 0 });
    expect(min!.fields.Pac!.type).toBe("float");
    expect(min!.fields.temperature!.type).toBe("int");
  });
});

describe("day records", () => {
  test("day line", () => {
    const points = collect(['da[dx++]="01.03.21|35487;0|35217;0"']).points("S");
    expect(points.map((p) => [p.tags.inverter, p.time, fields(p)])).toEqual([
      ["WR 01", "2021-02-28T23:00:00Z", { Eday: 35487, PacMax: 0 }],
      ["WR 02", "2021-02-28T23:00:00Z", { Eday: 35217, PacMax: 0 }],
    ]);
  });

  test("day segment with fewer than two values is skipped", () => {
    const points = collect(['da[dx++]="01.03.21|35487|35217;0"']).points("S");
    expect(points.map((p) => p.tags.inverter)).toEqual(["WR 02"]);
  });
});

describe("malformed records", () => {
  test("lines without a record prefix are ignored", () => {
    expect(collect(["var x = 1", "// comment", "", "mi=0"]).size).toBe(0);
  });

  test("too many segments skip the whole line", () => {
    expect(collect(['m[mi++]="01.03.21 12:00:00|1;2;3;4|1;2;3;4|1;2;3;4"']).size).toBe(0);
  });

  test("segment with wrong length is skipped, others are read", () => {
    const points = collect(['m[mi++]="01.03.21 12:00:00|1;2;3;4;5;6|7;8;9;10;11"']).points("S");
    const mins = byMeasurement(points, "solarlog_min");
    expect(mins.map((p) => p.tags.inverter)).toEqual(["WR 02"]);
    expect(fields(mins[0])).toEqual({ Eday: 9, Pac: 7, temperature: 11 });
  });

  test("invalid timestamp skips the line", () => {
    expect(collect(['m[mi++]="99.99.21 12:00:00|1;2;3;4"']).size).toBe(0);
  });

  test("non-numeric values skip the segment", () => {
    expect(collect(['m[mi++]="01.03.21 12:00:00|x;2;3;4"']).size).toBe(0);
  });
});

describe("filtering and de-duplication", () => {
  test("records before the last stored day are dropped", () => {
    const c = collect(['m[mi++]="28.02.21 23:55:00|1;2;3;4"', 'm[mi++]="01.03.21 00:05:00|1;2;3;4"']);
    expect(byMeasurement(c.points("S"), "solarlog_min").map((p) => p.time)).toEqual(["2021-02-28T23:05:00Z"]);
  });

  test("last stored day is taken in the configured time zone", () => {
    // 2021-02-28T23:30Z is 2021-03-01 00:30 in Berlin -> records from 01.03.21 on are kept
    const last = DateTime.fromISO("2021-02-28T23:30:00Z");
    const c = collect(['da[dx++]="28.02.21|1;0"', 'da[dx++]="01.03.21|2;0"'], [info(0)], last);
    expect(c.points("S").map((p) => p.fields.Eday!.value)).toEqual([2]);
  });

  test("same day in two files collapses, last one wins", () => {
    const c = new DataCollection([info(0)], Z, LAST);
    c.addFile('da[dx++]="01.03.21|100;0"');
    c.addFile('da[dx++]="01.03.21|150;5"');
    const points = c.points("S");
    expect(points).toHaveLength(1);
    expect(fields(points[0])).toEqual({ Eday: 150, PacMax: 5 });
  });

  test("same minute twice collapses", () => {
    const c = collect(['m[mi++]="01.03.21 12:00:00|1;2;3;4"', 'm[mi++]="01.03.21 12:00:00|5;6;7;8"']);
    expect(c.size).toBe(2); // one minute + one string point
    expect(fields(byMeasurement(c.points("S"), "solarlog_min")[0])).toMatchObject({ Pac: 5 });
  });

  test("clear empties the collection", () => {
    const c = collect(['m[mi++]="01.03.21 12:00:00|1;2;3;4"']);
    c.clear();
    expect(c.size).toBe(0);
  });
});
