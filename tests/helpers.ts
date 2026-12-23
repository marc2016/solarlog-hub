import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PointData } from "../src/model.ts";

export const TESTS_DIR = dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = dirname(TESTS_DIR);

/** Reads a fixture like a Solar-Log file (ISO-8859-1). */
export function readFixture(relativeToRoot: string): string {
  return readFileSync(join(ROOT_DIR, relativeToRoot)).toString("latin1");
}

export function sortPoints(points: PointData[]): PointData[] {
  const key = (p: PointData) =>
    `${p.measurement}\u0000${JSON.stringify(Object.fromEntries(Object.entries(p.tags).sort()))}\u0000${p.time}`;
  return [...points].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}
