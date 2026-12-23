import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { influxdb2 } from "../src/database/influxdb2/driver.ts";
import { fluxString, lastRecordQuery } from "../src/database/influxdb2/flux.ts";
import { toInfluxPoint } from "../src/database/influxdb2/points.ts";
import { WRITE_BATCH_SIZE } from "../src/database/influxdb2/writer.ts";
import type { Database } from "../src/database/types.ts";
import type { PointData } from "../src/model.ts";
import { respondError, startInfluxStub, type InfluxStub } from "./influxStub.ts";

const minute: PointData = {
  measurement: "solarlog_min",
  tags: { group: "Süd", inverter: "WR 01", system: "PV-Anlage" },
  time: "2021-03-01T22:55:00Z",
  fields: {
    Eday: { type: "float", value: 50214 },
    Pac: { type: "float", value: 10 },
    temperature: { type: "int", value: 21 },
  },
};

describe("point mapping", () => {
  test("minute point line protocol", () => {
    expect(
      toInfluxPoint(minute).toLineProtocol({
        getDefaultTags: () => ({}),
        convertTime: (d: unknown) => String((d as Date).getTime() / 1000),
      } as never),
    ).toBe(
      "solarlog_min,group=Süd,inverter=WR\\ 01,system=PV-Anlage Eday=50214,Pac=10,temperature=21i 1614639300",
    );
  });

  test("string point", () => {
    const p = toInfluxPoint({
      measurement: "solarlog_min_strings",
      tags: { group: "nogroup", inverter: "WR 01", system: "S", string: "String 1" },
      time: "2021-03-01T22:55:00Z",
      fields: { Pdc: { type: "float", value: 20 }, Udc: { type: "float", value: 30 } },
    });
    expect(p.toLineProtocol()).toMatch(
      /^solarlog_min_strings,group=nogroup,inverter=WR\\ 01,string=String\\ 1,system=S Pdc=20,Udc=30 /,
    );
  });

  test("day point across DST uses local midnight", () => {
    const p = toInfluxPoint({
      measurement: "solarlog_day",
      tags: { group: "nogroup", inverter: "WR 01", system: "S" },
      time: "2023-07-20T22:00:00Z",
      fields: { Eday: { type: "float", value: 32203 }, PacMax: { type: "float", value: 0 } },
    });
    const ns = BigInt(Date.parse("2023-07-20T22:00:00Z")) * 1_000_000n;
    expect(p.toLineProtocol()).toBe(
      `solarlog_day,group=nogroup,inverter=WR\\ 01,system=S Eday=32203,PacMax=0 ${ns}`,
    );
  });
});

describe("InfluxDB driver", () => {
  let stub: InfluxStub;
  let db: Database;
  beforeEach(async () => {
    stub = await startInfluxStub();
    db = influxdb2.open({ url: stub.url, org: "home", bucket: "solar", token: "tok" });
  });
  afterEach(async () => stub.close());

  test("last record found", async () => {
    stub.queryRows = [{ _time: "2021-03-01T13:00:00Z" }];
    const t = await db.lastRecord("PV-Anlage");
    expect(t!.toUTC().toISO()).toBe("2021-03-01T13:00:00.000Z");
    const q = JSON.parse(stub.requests[0]!.body).query as string;
    expect(q).toContain('r.system == "PV-Anlage"');
    expect(q).toContain('from(bucket: "solar")');
    expect(stub.requests[0]!.auth).toBe("Token tok");
  });

  test("empty bucket gives null", async () => {
    stub.queryRows = [];
    expect(await db.lastRecord("PV-Anlage")).toBeNull();
  });

  test("query is filtered by system so other installations are ignored", () => {
    expect(lastRecordQuery("solar", "Dach")).toContain('r.system == "Dach"');
    expect(lastRecordQuery("solar", 'x"y')).toContain('r.system == "x\\"y"');
    expect(fluxString("a${b}")).toBe('"a\\${b}"');
  });

  test("writes in batches of at most 10 000 points", async () => {
    const points = Array.from({ length: 25_000 }, (_, i) => ({
      ...minute,
      time: new Date(Date.UTC(2021, 0, 1) + i * 60_000).toISOString().replace(".000", ""),
    }));
    await db.write(points);
    await db.close();
    const lines = stub.writes.map((w) => w.body.split("\n").filter(Boolean).length);
    expect(lines.reduce((a, b) => a + b, 0)).toBe(25_000);
    expect(Math.max(...lines)).toBeLessThanOrEqual(WRITE_BATCH_SIZE);
    expect(stub.writes[0]!.query.get("bucket")).toBe("solar");
    expect(stub.writes[0]!.query.get("precision")).toBe("s");
    expect(stub.writes[0]!.body.split("\n")[0]).toBe(
      "solarlog_min,group=Süd,inverter=WR\\ 01,system=PV-Anlage Eday=50214,Pac=10,temperature=21i 1609459200",
    );
  });

  test("a failed write rejects", async () => {
    stub.handlers.set("/api/v2/write", (_r, res) => respondError(res, 500, "disk full"));
    await expect(db.write([minute])).rejects.toThrow();
    await db.close();
    expect(stub.writes).toHaveLength(0);
    expect(stub.requests.filter((r) => r.path === "/api/v2/write")).toHaveLength(1); // no retries
  });
});
