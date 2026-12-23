import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DateTime } from "luxon";
import { describe, expect, test } from "vitest";
import type { PointData } from "../src/model.ts";
import { DataCollection } from "../src/parse/collect.ts";
import { TESTS_DIR, readFixture, sortPoints } from "./helpers.ts";

interface Golden {
  meta: {
    set: string;
    baseVars: string;
    files: string[];
    lastRecord: string;
    system: string;
    timezone: string;
  };
  points: PointData[];
}

const goldenDir = join(TESTS_DIR, "golden");
const sets = readdirSync(goldenDir).filter((f) => f.endsWith(".json"));

describe("golden output of the Python implementation", () => {
  test("golden files exist", () => expect(sets.length).toBeGreaterThanOrEqual(3));

  test.each(sets)("%s", (file) => {
    const golden = JSON.parse(readFileSync(join(goldenDir, file), "utf8")) as Golden;
    const { meta } = golden;
    const lastRecord = DateTime.fromISO(meta.lastRecord, { setZone: true });
    const collection = DataCollection.fromBaseVars(readFixture(meta.baseVars), meta.timezone, lastRecord);
    for (const f of meta.files) collection.addFile(readFixture(f));

    const actual = sortPoints(collection.points(meta.system));
    const expected = sortPoints(golden.points);
    expect(actual.length).toBe(expected.length);
    // Compare point by point for a readable diff on the first mismatch.
    for (let i = 0; i < expected.length; i++) {
      expect(actual[i], `point ${i}`).toEqual(expected[i]);
    }
  });
});
