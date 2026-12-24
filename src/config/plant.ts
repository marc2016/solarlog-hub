import { DateTime } from "luxon";
import { isObject, type FieldErrors } from "./validation.ts";

/** Optional facts about a plant. Only values that were entered are stored. */
export interface Plant {
  /** Installed power in kWp. */
  peakPower?: number;
  /** yyyy-MM-dd */
  commissionedOn?: string;
  /** Payment per kWh fed into the grid, in cents. Amounts are shown once it is set. */
  feedInTariff?: number;
  /** Price per kWh bought from the grid, in cents: what a self-consumed kWh saves. */
  electricityPrice?: number;
  /** Share of the yield that is used on site, in percent. */
  selfConsumption?: number;
  /** Purchase cost in euros. */
  cost?: number;
  /** Degrees north. The location is only used for weather and expected yields. */
  latitude?: number;
  /** Degrees east. */
  longitude?: number;
  /** Tilt of the modules in degrees, 0 = flat. */
  tilt?: number;
  /** Direction the modules face in degrees: 0 = south, -90 = east, 90 = west. */
  azimuth?: number;
}

type NumberKey = Exclude<keyof Plant, "commissionedOn">;

const NUMBERS: Record<NumberKey, { min: number; max: number; message: string }> = {
  peakPower: { min: 0.1, max: 1_000_000, message: "Leistung muss mindestens 0,1 kWp betragen" },
  feedInTariff: { min: 0, max: 100, message: "Vergütung muss zwischen 0 und 100 Cent liegen" },
  electricityPrice: { min: 0, max: 200, message: "Strompreis muss zwischen 0 und 200 Cent liegen" },
  selfConsumption: { min: 0, max: 100, message: "Eigenverbrauch muss zwischen 0 und 100 % liegen" },
  cost: { min: 1, max: 1_000_000_000, message: "Kosten müssen mindestens 1 € betragen" },
  latitude: { min: -90, max: 90, message: "Breitengrad muss zwischen -90 und 90 liegen" },
  longitude: { min: -180, max: 180, message: "Längengrad muss zwischen -180 und 180 liegen" },
  tilt: { min: 0, max: 90, message: "Neigung muss zwischen 0 und 90 Grad liegen" },
  azimuth: { min: -180, max: 180, message: "Ausrichtung muss zwischen -180 und 180 Grad liegen" },
};

/**
 * Validates the plant facts of an installation. Input that is left out keeps the stored
 * facts; otherwise it replaces them, and empty values are not stored.
 */
export function buildPlant(
  input: unknown,
  existing: Plant | undefined,
  errors: FieldErrors,
): Plant | undefined {
  if (input === undefined) return existing;
  if (input === null) return undefined;
  if (!isObject(input)) {
    errors.plant = "Ungültige Daten";
    return undefined;
  }
  const plant: Plant = {};
  for (const [key, { min, max, message }] of Object.entries(NUMBERS) as [
    NumberKey,
    (typeof NUMBERS)[NumberKey],
  ][]) {
    const value = parseNumber(input[key], max >= 1000);
    if (value === undefined) continue;
    if (value === "grouped") errors[`plant.${key}`] = "Bitte ohne Tausenderpunkt eingeben";
    else if (Number.isNaN(value)) errors[`plant.${key}`] = "Muss eine Zahl sein";
    else if (value < min || value > max) errors[`plant.${key}`] = message;
    else plant[key] = value;
  }
  const date = input.commissionedOn;
  if (date !== undefined && date !== null && date !== "") {
    if (typeof date !== "string" || !DateTime.fromFormat(date, "yyyy-MM-dd").isValid)
      errors["plant.commissionedOn"] = "Ungültiges Datum";
    else plant.commissionedOn = date;
  }

  const failed = (key: keyof Plant) => errors[`plant.${key}`] !== undefined;
  if (plant.selfConsumption && plant.electricityPrice === undefined && !failed("electricityPrice"))
    errors["plant.electricityPrice"] = "Für den Eigenverbrauch wird der Strompreis gebraucht";
  if (
    (plant.cost !== undefined || plant.selfConsumption) &&
    plant.feedInTariff === undefined &&
    !failed("feedInTariff")
  )
    errors["plant.feedInTariff"] = "Für die Beträge wird die Vergütung gebraucht, notfalls 0";
  const needs = (when: (keyof Plant)[], needed: (keyof Plant)[], message: string) => {
    if (when.every((key) => plant[key] === undefined)) return;
    for (const key of needed)
      if (plant[key] === undefined && !failed(key)) errors[`plant.${key}`] ??= message;
  };
  const location = ["latitude", "longitude"] as const;
  const angles = ["tilt", "azimuth"] as const;
  needs([...location], [...location], "Breitengrad und Längengrad gehören zusammen");
  needs([...angles], [...location, ...angles, "peakPower"], "Wird für den erwarteten Ertrag gebraucht");
  return Object.keys(plant).length > 0 ? plant : undefined;
}

/** Accepts a decimal comma. "12.500" is refused where it could mean 12.5 or 12500. */
function parseNumber(value: unknown, large: boolean): number | "grouped" | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  if (typeof value !== "string") return NaN;
  const text = value.trim().replace("−", "-");
  if (!text) return undefined;
  if (large && /^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(text)) return "grouped";
  return /^-?\d+([.,]\d+)?$/.test(text) ? Number(text.replace(",", ".")) : NaN;
}
