import type { WriteApi } from "@influxdata/influxdb-client";
import type { PointData } from "../../model.ts";
import { toInfluxPoint } from "./points.ts";

export const WRITE_BATCH_SIZE = 10_000;

/** PointWriter decides when to send: the client must never send or retry on its own. */
export const WRITE_OPTIONS = {
  batchSize: WRITE_BATCH_SIZE + 1,
  flushInterval: 0,
  maxRetries: 0,
  maxBufferLines: WRITE_BATCH_SIZE + 1,
};

/** Writes points in requests of at most WRITE_BATCH_SIZE points; failures reject. */
export class PointWriter {
  constructor(private readonly api: WriteApi) {}

  async write(points: PointData[]): Promise<void> {
    for (let i = 0; i < points.length; i += WRITE_BATCH_SIZE) {
      this.api.writePoints(points.slice(i, i + WRITE_BATCH_SIZE).map(toInfluxPoint));
      await this.api.flush();
    }
  }

  async close(): Promise<void> {
    try {
      await this.api.close();
    } catch {
      // nothing buffered that we still care about
    }
  }
}
