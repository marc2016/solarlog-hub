/** Messages per field, in German: they are shown in the UI. */
export type FieldErrors = Record<string, string>;

export const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
