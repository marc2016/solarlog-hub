import { MEASUREMENT_DAY, MEASUREMENT_MIN, MEASUREMENT_STRINGS } from "../model.ts";
import { isObject, type FieldErrors } from "./validation.ts";

/** Names under which the weather of a plant is stored. Only values that differ from the defaults. */
export interface WeatherSettings {
  measurement?: string;
  /** Value of the tag `system`; otherwise the name of the installation. */
  system?: string;
}

const MAX_LENGTH = 100;
const TAKEN = [MEASUREMENT_MIN, MEASUREMENT_STRINGS, MEASUREMENT_DAY];

/** Input that is left out keeps the stored names; otherwise it replaces them, and empty ones are not stored. */
export function buildWeather(
  input: unknown,
  existing: WeatherSettings | undefined,
  errors: FieldErrors,
): WeatherSettings | undefined {
  if (input === undefined) return existing;
  if (input === null) return undefined;
  if (!isObject(input)) {
    errors.weather = "Ungültige Daten";
    return undefined;
  }
  const weather: WeatherSettings = {};
  for (const key of ["measurement", "system"] as const) {
    const value = input[key];
    if (value === undefined || value === null) continue;
    if (typeof value !== "string") {
      errors[`weather.${key}`] = "Muss Text sein";
      continue;
    }
    const text = value.trim();
    if (!text) continue;
    if (text.length > MAX_LENGTH) errors[`weather.${key}`] = `Höchstens ${MAX_LENGTH} Zeichen`;
    else if (/\p{Cc}/u.test(text)) errors[`weather.${key}`] = "Ungültiges Zeichen";
    // InfluxDB keeps names with _ for itself.
    else if (key === "measurement" && (text.startsWith("_") || TAKEN.includes(text)))
      errors[`weather.${key}`] = "Dieser Name ist vergeben";
    else weather[key] = text;
  }
  return Object.keys(weather).length > 0 ? weather : undefined;
}
