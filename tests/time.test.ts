import { describe, expect, test } from "vitest";
import { localDay, parseRecordDate, parseRecordTime, toInfluxTime } from "../src/parse/time.ts";

const Z = "Europe/Berlin";
const utc = (s: string, d = parseRecordTime(s, Z)) => (d ? toInfluxTime(d) : null);

describe("record time parsing", () => {
  test("winter time", () => expect(utc("01.03.21 23:55:00")).toBe("2021-03-01T22:55:00Z"));
  test("summer time", () => expect(utc("21.07.23 12:00:00")).toBe("2023-07-21T10:00:00Z"));

  test("spring-forward gap resolves like pytz (same instant)", () => {
    // 02:30 does not exist on 2023-03-26; pytz.localize gives 02:30+01:00 = 01:30Z
    expect(utc("26.03.23 02:30:00")).toBe("2023-03-26T01:30:00Z");
  });

  test("autumn overlap resolves to standard time like pytz", () => {
    // 02:30 happens twice on 2023-10-29; pytz.localize(is_dst=False) gives +01:00
    expect(utc("29.10.23 02:30:00")).toBe("2023-10-29T01:30:00Z");
  });

  test("day at local midnight", () => {
    expect(toInfluxTime(parseRecordDate("21.07.23", Z)!)).toBe("2023-07-20T22:00:00Z");
    expect(toInfluxTime(parseRecordDate("01.03.21", Z)!)).toBe("2021-02-28T23:00:00Z");
  });

  test("invalid input yields null", () => {
    expect(parseRecordTime("31.02.21 10:00:00", Z)).toBeNull();
    expect(parseRecordTime("garbage", Z)).toBeNull();
    expect(parseRecordDate("", Z)).toBeNull();
  });

  test("localDay uses the configured zone", () => {
    const t = parseRecordTime("01.03.21 00:30:00", Z)!; // 2021-02-28T23:30Z
    expect(localDay(t, Z)).toBe("2021-03-01");
    expect(localDay(t, "UTC")).toBe("2021-02-28");
  });
});
