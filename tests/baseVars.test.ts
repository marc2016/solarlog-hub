import { describe, expect, test } from "vitest";
import { ConfigError, invertersFromBaseVars, normaliseInverterName } from "../src/model.ts";
import { parseBaseVars } from "../src/parse/baseVars.ts";
import { readFixture } from "./helpers.ts";

const inverters = (src: string) => invertersFromBaseVars(parseBaseVars(src));

describe("parseBaseVars", () => {
  test("reads vars, nested assignments and new Array", () => {
    const vars = parseBaseVars(
      [
        'var HPLeistung="100 kwp"',
        "var AnzahlWR = 2",
        "var WRInfo=new Array(AnzahlWR)",
        'WRInfo[0]=new Array("PAC7","1",7800,1,"WR 1",1,null,null,0,null,14,0,1,1000,null)',
        "WRInfo[0][16]=1",
        "var neg = -5",
        "var flag = true",
      ].join("\r\n"),
    );
    expect(vars.HPLeistung).toBe("100 kwp");
    expect(vars.AnzahlWR).toBe(2);
    expect(vars.neg).toBe(-5);
    expect(vars.flag).toBe(true);
    const wr0 = (vars.WRInfo as unknown[])[0] as unknown[];
    expect(wr0[0]).toBe("PAC7");
    expect(wr0[4]).toBe("WR 1");
    expect(wr0[16]).toBe(1);
  });

  test("never executes code", () => {
    const g = globalThis as Record<string, unknown>;
    delete g.__pwned;
    parseBaseVars('var x = (function(){ globalThis.__pwned = 1; return 1 })()\nvar y = "ok"');
    expect(g.__pwned).toBeUndefined();
  });

  test("falls back to per-line parsing when one line is broken", () => {
    const vars = parseBaseVars('var a = 1\nvar b = = broken\nvar c = "x"');
    expect(vars.a).toBe(1);
    expect(vars.c).toBe("x");
    expect("b" in vars).toBe(false);
  });
});

describe("inverters from base_vars.js", () => {
  test("two inverters configured (tests/assets)", () => {
    const list = inverters(readFixture("tests/assets/base_vars.js"));
    expect(list).toHaveLength(2);
    expect(list.map((i) => i.index)).toEqual([0, 1]);
    expect(list.map((i) => i.name)).toEqual(["WR 01", "WR 02"]);
    expect(list[0]!.type).toBe("PÄC7");
    expect(list[1]!.type).toBe("PAC7");
    expect(list[0]!.power).toBe(7800);
    expect(list.every((i) => i.group === "nogroup")).toBe(true);
    expect(list.every((i) => i.strings.join() === "String 1")).toBe(true);
  });

  test("groups with umlauts (tests/groups)", () => {
    const list = inverters(readFixture("tests/groups/base_vars.js"));
    expect(list).toHaveLength(15);
    expect(list[0]).toMatchObject({ name: "WR 01", group: "Süd" });
    expect(list[7]).toMatchObject({ name: "WR 01", group: "Nord" });
    expect(list[12]).toMatchObject({ name: "WR 06", group: "Süd" });
    expect(list[14]).toMatchObject({ name: "WR 08", group: "Nord" });
  });

  test("inverter not listed in any group gets nogroup", () => {
    const list = inverters(
      [
        'WRInfo[0]=new Array("T","1",1,1,"WR 1")',
        'WRInfo[1]=new Array("T","2",1,1,"WR 2")',
        'AnlagenGrp[0]=new Array("Süd",null,950,3800)',
        "AnlagenGrp[0][1]=new Array()",
        "AnlagenGrp[0][1][0]=1",
      ].join("\n"),
    );
    expect(list[0]!.group).toBe("Süd");
    expect(list[1]!.group).toBe("nogroup");
  });

  test("named strings", () => {
    const list = inverters(
      ['WRInfo[0]=new Array("T","1",1,1,"WR 1",1,null)', 'WRInfo[0][6]=new Array("Ost","West")'].join("\n"),
    );
    expect(list[0]!.strings).toEqual(["Ost", "West"]);
  });

  test("no inverters", () => {
    expect(() => inverters('var HPLeistung="1"')).toThrow(ConfigError);
    expect(() => inverters('var HPLeistung="1"')).toThrow("No inverter in config found");
  });
});

describe("normaliseInverterName", () => {
  test.each([
    ["WR 1", "WR 01"],
    ["WR 12", "WR 12"],
    ["WR 123", "WR 123"],
    ["Garage", "Garage"],
    ["WR", "WR"],
  ])("%s -> %s", (input, expected) => expect(normaliseInverterName(input)).toBe(expected));
});
