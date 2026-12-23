import { influxdb2 } from "./influxdb2/driver.ts";
import type { DatabaseDriver } from "./types.ts";

const drivers = new Map<string, DatabaseDriver>();

export function registerDriver(driver: DatabaseDriver): void {
  drivers.set(driver.type, driver);
}

export const findDriver = (type: string): DatabaseDriver | undefined => drivers.get(type);

export function getDriver(type: string): DatabaseDriver {
  const driver = drivers.get(type);
  if (!driver) throw new Error(`Unknown database type "${type}"`);
  return driver;
}

export const allDrivers = (): DatabaseDriver[] => [...drivers.values()];

// Supported databases. Add new drivers here.
registerDriver(influxdb2);
