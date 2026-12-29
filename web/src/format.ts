/** de-DE formatting in the server's time zone. */
let zone = "Europe/Berlin";
export const setTimeZone = (z: string) => (zone = z);
export const timeZone = () => zone;

const nf = (digits: number) =>
  new Intl.NumberFormat("de-DE", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Watts -> "3,25 kW" (or "850 W" below 1 kW). */
export function formatPower(w: number): string {
  if (Math.abs(w) < 1000) return `${nf(0).format(w)} W`;
  return `${nf(w >= 100_000 ? 1 : 2).format(w / 1000)} kW`;
}

/** Watt-hours -> "12,3 kWh" (MWh above 10 000 kWh). */
export function formatEnergy(wh: number): string {
  const kwh = wh / 1000;
  if (Math.abs(kwh) >= 10_000) return `${nf(1).format(kwh / 1000)} MWh`;
  return `${nf(kwh >= 100 ? 0 : 1).format(kwh)} kWh`;
}

/** Bytes -> "20,1 KB" */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${nf(0).format(bytes)} Byte`;
  return bytes < 1_000_000 ? `${nf(1).format(bytes / 1000)} KB` : `${nf(1).format(bytes / 1_000_000)} MB`;
}

export function formatNumber(n: number, digits = 0): string {
  return nf(digits).format(n);
}

/** A number as typed into a form: decimal comma, no grouping. */
export const formatDecimal = (n: number) =>
  new Intl.NumberFormat("de-DE", { useGrouping: false, maximumFractionDigits: 6 }).format(n);

export const formatMoney = (euros: number, digits = 2) => `${nf(digits).format(euros)} €`;

export const formatYieldPerKwp = (kwh: number) => `${nf(2).format(kwh)} kWh/kWp`;

/** "2031-06-04" -> "Juni 2031" */
export const formatMonth = (isoDate: string) =>
  new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${isoDate}T00:00:00Z`),
  );

/** "2031-06-04" -> "Juni" */
export const formatMonthName = (isoDate: string) =>
  new Intl.DateTimeFormat("de-DE", { month: "long", timeZone: "UTC" }).format(
    new Date(`${isoDate}T00:00:00Z`),
  );

/** "2031-06-04" -> "4. Juni" */
export const formatShortDay = (isoDate: string) =>
  new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${isoDate}T00:00:00Z`),
  );

/** Share of days with data; rounded down, so 100 % means that nothing is missing. */
export const formatDayShare = (days: number, missing: number) =>
  missing === 0 ? "100 %" : `${nf(1).format(Math.floor((1 - missing / days) * 1000) / 10)} %`;

export const formatDays = (n: number) => (n === 1 ? "1 Tag" : `${nf(0).format(n)} Tage`);

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "–";
  return new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: zone }).format(
    new Date(iso),
  );
}

/** The local day of an instant. */
export const formatDayOf = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: zone }).format(new Date(iso));

/** The local day of an instant as yyyy-MM-dd. */
export const isoDayOf = (time: string | Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(time));

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "–";
  return new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: zone }).format(
    new Date(iso),
  );
}

export function formatDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y!, m! - 1, d!)));
}

/** "vor 7 Min.", "vor 2 Std.", "in 3 Min." */
export function formatRelative(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "–";
  const diff = new Date(iso).getTime() - now;
  const rtf = new Intl.RelativeTimeFormat("de-DE", { numeric: "auto", style: "short" });
  const abs = Math.abs(diff);
  if (abs < 60_000) return diff < 0 ? "gerade eben" : "gleich";
  if (abs < 3_600_000) return rtf.format(Math.round(diff / 60_000), "minute");
  if (abs < 86_400_000) return rtf.format(Math.round(diff / 3_600_000), "hour");
  return rtf.format(Math.round(diff / 86_400_000), "day");
}

/** Today's date (yyyy-MM-dd) in the server time zone. */
export const todayIso = () => isoDayOf(new Date());

export function formatInterval(seconds: number): string {
  if (seconds % 3600 === 0) return `${seconds / 3600} Std.`;
  if (seconds % 60 === 0) return `${seconds / 60} Min.`;
  return `${seconds} s`;
}

export const ROLE_LABELS = { read: "Lesen", write: "Lesen und schreiben" } as const;
