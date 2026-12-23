import type { DateTime } from "luxon";
import { InverterData, invertersFromBaseVars, type InverterInfo, type PointData } from "../model.ts";
import { parseBaseVars } from "./baseVars.ts";
import { RecordParser } from "./records.ts";
import { localDay } from "./time.ts";

/** Parsed inverters plus the datapoints collected from record files. */
export class DataCollection {
  readonly inverters: InverterData[];
  private readonly parser: RecordParser;

  constructor(
    readonly infos: InverterInfo[],
    zone: string,
    lastRecord: DateTime,
  ) {
    const firstDay = localDay(lastRecord, zone);
    this.inverters = infos.map((info) => new InverterData(info, zone, firstDay));
    this.parser = new RecordParser(this.inverters, zone);
  }

  static fromBaseVars(baseVarsText: string, zone: string, lastRecord: DateTime): DataCollection {
    return new DataCollection(invertersFromBaseVars(parseBaseVars(baseVarsText)), zone, lastRecord);
  }

  addFile(text: string): void {
    this.parser.parseText(text);
  }

  get size(): number {
    return this.inverters.reduce((n, inv) => n + inv.size, 0);
  }

  points(system: string): PointData[] {
    return this.inverters.flatMap((inv) => inv.toPoints(system));
  }

  clear(): void {
    for (const inv of this.inverters) inv.clear();
  }
}
