import { isObject, type FieldErrors } from "./validation.ts";

/** Warning settings of an installation. Only values that were chosen are stored. */
export interface AlertSettings {
  enabled?: boolean;
  /** Warn below this share (percent) of the expected yield, of the other plants and per string. */
  threshold?: number;
}

export const DEFAULT_THRESHOLD = 60;
export const MIN_THRESHOLD = 10;
export const MAX_THRESHOLD = 95;

/** Left out = keep, otherwise replaces the settings; empty values fall back to the defaults. */
export function buildAlertSettings(
  input: unknown,
  existing: AlertSettings | undefined,
  errors: FieldErrors,
): AlertSettings | undefined {
  if (input === undefined) return existing;
  if (input === null) return undefined;
  if (!isObject(input)) {
    errors.alerts = "Ungültige Daten";
    return undefined;
  }
  const settings: AlertSettings = {};
  const { enabled, threshold } = input;
  if (typeof enabled === "boolean") settings.enabled = enabled;
  else if (enabled !== undefined && enabled !== null) errors["alerts.enabled"] = "Muss ja oder nein sein";
  if (threshold !== undefined && threshold !== null && threshold !== "") {
    const n = typeof threshold === "string" ? Number(threshold) : threshold;
    if (typeof n !== "number" || !Number.isInteger(n) || n < MIN_THRESHOLD || n > MAX_THRESHOLD)
      errors["alerts.threshold"] =
        `Schwelle muss eine ganze Zahl zwischen ${MIN_THRESHOLD} und ${MAX_THRESHOLD} % sein`;
    else settings.threshold = n;
  }
  return Object.keys(settings).length > 0 ? settings : undefined;
}

/** The settings in effect: own plants warn by default, observed ones do not. */
export const alertSettings = (i: { alerts?: AlertSettings; observed?: true }): Required<AlertSettings> => ({
  enabled: i.alerts?.enabled ?? !i.observed,
  threshold: i.alerts?.threshold ?? DEFAULT_THRESHOLD,
});
