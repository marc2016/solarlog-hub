import { DateTime } from "luxon";
import type { Message } from "../alerts/channels.ts";
import type { MonthlyReport, PlantReport, PreviousYear } from "./report.ts";

const number = (n: number, digits: number) =>
  new Intl.NumberFormat("de-DE", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);

function energy(wh: number): string {
  const kwh = wh / 1000;
  return `${number(kwh, kwh >= 100 ? 0 : 1)} kWh`;
}
const money = (euros: number) => `${number(euros, 2)} €`;
const onDays = (n: number) => (n === 1 ? "An einem Tag" : `An ${n} Tagen`);

/** "+5 %", or null when there is nothing to compare. */
function change({ now, before }: { now: number; before: number }): string | null {
  if (before <= 0) return null;
  const format = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0, signDisplay: "exceptZero" });
  return `${format.format((now / before - 1) * 100)} %`;
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

interface Row {
  name: string;
  energy: string;
  previous: string;
  change: string;
  revenue: string | null;
}

/** Writes the report as an e-mail: a table for mail programs that show HTML, and the same as text. */
export function composeReport(report: MonthlyReport): Message {
  const { month, plants } = report;
  const label = month.setLocale("de").toFormat("LLLL yyyy");
  const labelBefore = month.minus({ years: 1 }).setLocale("de").toFormat("LLLL yyyy");
  const title = `Solarlog Hub: Monatsbericht ${label}`;

  const rows = plants.map(plantRow);
  if (plants.length > 1) rows.push(totalRow(plants));
  const withRevenue = rows.some((r) => r.revenue !== null);
  const notes = plants.map((p) => notesOf(p, month.zoneName!));
  const footer = footnotes(report);

  const text = [
    `Monatsbericht ${label}`,
    ...rows.map((r, i) =>
      [
        r.name,
        `Ertrag: ${r.energy}`,
        `${labelBefore}: ${r.previous}${r.change === "–" ? "" : ` (${r.change})`}`,
        ...(r.revenue === null ? [] : [`Erlös: ${r.revenue}`]),
        ...(notes[i] ?? []).map((n) => `- ${n}`),
      ].join("\n"),
    ),
    ...footer,
  ].join("\n\n");

  const cell = (tag: "th" | "td", content: string, right = true) =>
    `<${tag} style="padding:6px 10px;border-bottom:1px solid #ddd;text-align:${right ? "right" : "left"}">${escapeHtml(content)}</${tag}>`;
  const line = (tag: "th" | "td", r: Row) =>
    `<tr>${cell(tag, r.name, false)}${cell(tag, r.energy)}${cell(tag, r.previous)}${cell(tag, r.change)}${
      withRevenue ? cell(tag, r.revenue ?? "–") : ""
    }</tr>`;
  const header = {
    name: "Anlage",
    energy: "Ertrag",
    previous: labelBefore,
    change: "Änderung",
    revenue: "Erlös",
  };
  const html = [
    `<div style="font-family:sans-serif;font-size:14px;line-height:1.5">`,
    `<h1 style="font-size:20px">Monatsbericht ${escapeHtml(label)}</h1>`,
    `<table style="border-collapse:collapse;font-size:14px">`,
    line("th", header),
    ...rows.map((r, i) => line(i < plants.length ? "td" : "th", r)),
    `</table>`,
    `<h2 style="font-size:16px">Störungen und Hinweise</h2>`,
    ...plants.map(
      (p, i) =>
        `<p><strong>${escapeHtml(p.name)}</strong></p><ul>${notes[i]!.map((n) => `<li>${escapeHtml(n)}</li>`).join("")}</ul>`,
    ),
    ...footer.map((f) => `<p style="color:#666">${escapeHtml(f)}</p>`),
    `</div>`,
  ].join("\n");
  return { title, text, html };
}

function plantRow(p: PlantReport): Row {
  return {
    name: p.name,
    energy: p.energy === null ? "keine Daten" : energy(p.energy),
    previous: p.previous ? energy(p.previous.energy) : "keine Daten",
    change: (p.previous && change(p.previous.common)) ?? "–",
    revenue: p.revenue === null ? null : money(p.revenue),
  };
}

/** With a plant that has nothing to compare, the change of the sum would mislead. */
const isComparable = (plants: PlantReport[]) => plants.every((p) => p.previous && p.previous.common.days > 0);

function totalRow(plants: PlantReport[]): Row {
  const sum = (values: (number | null | undefined)[]) => values.reduce<number>((s, v) => s + (v ?? 0), 0);
  const previous = plants.map((p) => p.previous).filter((p): p is PreviousYear => p !== null);
  const revenues = plants.map((p) => p.revenue).filter((r) => r !== null);
  return {
    name: "Alle Anlagen",
    energy: energy(sum(plants.map((p) => p.energy))),
    previous: previous.length > 0 ? energy(sum(previous.map((p) => p.energy))) : "keine Daten",
    change:
      (isComparable(plants) &&
        change({
          now: sum(previous.map((p) => p.common.now)),
          before: sum(previous.map((p) => p.common.before)),
        })) ||
      "–",
    revenue: revenues.length > 0 ? money(sum(revenues)) : null,
  };
}

/** Problems first, then what one has to know to read the numbers. */
function notesOf(p: PlantReport, zone: string): string[] {
  const date = (iso: string) => DateTime.fromISO(iso).setZone(zone).toFormat("dd.MM.");
  const period = ({ since, endedAt }: { since: string; endedAt: string | null }) => {
    if (endedAt === null) return `seit ${date(since)}`;
    return date(since) === date(endedAt) ? date(since) : `${date(since)} bis ${date(endedAt)}`;
  };
  const notes = p.problems.map((f) => `${[...new Set(f.periods.map(period))].join(", ")}: ${f.text}`);
  if (notes.length === 0)
    notes.push(p.watched ? "Keine Störungen gemeldet." : "Warnungen sind für diese Anlage ausgeschaltet.");
  if (p.startsOn) notes.push(`Erträge sind erst ab dem ${date(p.startsOn)} gespeichert.`);
  if (p.missingDays > 0) notes.push(`${onDays(p.missingDays)} fehlt der Ertrag.`);
  if (p.previous?.partial)
    notes.push(
      p.previous.common.days > 0
        ? `Die Änderung vergleicht nur die Tage, für die beide Jahre Werte haben (${p.previous.common.days}).`
        : "Kein Tag hat in beiden Jahren Werte, daher gibt es keinen Vergleich.",
    );
  return notes;
}

function footnotes({ plants, problemsSince, month }: MonthlyReport): string[] {
  const notes: string[] = [];
  if (problemsSince)
    notes.push(
      problemsSince >= month.plus({ months: 1 })
        ? `Der Hub zeichnet Störungen erst seit dem ${problemsSince.toFormat("dd.MM.yyyy")} auf, für diesen Monat also noch nicht.`
        : `Der Hub zeichnet Störungen erst seit dem ${problemsSince.toFormat("dd.MM.yyyy")} auf, frühere fehlen hier.`,
    );
  if (plants.length > 1 && isComparable(plants) && plants.some((p) => p.previous?.partial))
    notes.push("Auch die Änderung der Summe vergleicht nur Tage, für die beide Jahre Werte haben.");
  if (plants.some((p) => p.estimated && p.revenue !== null))
    notes.push("Der Erlös ist geschätzt, weil er auf dem eingetragenen Eigenverbrauch beruht.");
  return notes;
}
