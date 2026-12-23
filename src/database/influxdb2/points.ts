import { Point } from "@influxdata/influxdb-client";
import type { PointData } from "../../model.ts";

/** Maps a datapoint to an InfluxDB point with explicit float/int field types. */
export function toInfluxPoint(p: PointData): Point {
  const point = new Point(p.measurement);
  for (const [k, v] of Object.entries(p.tags)) point.tag(k, v);
  for (const [k, f] of Object.entries(p.fields)) {
    if (f.type === "int") point.intField(k, f.value);
    else point.floatField(k, f.value);
  }
  return point.timestamp(new Date(p.time));
}
