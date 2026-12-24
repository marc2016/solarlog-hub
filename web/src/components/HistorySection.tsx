import { useState } from "react";
import { api, type PeriodYield, type YieldHistory } from "../api.ts";
import { formatEnergy, formatMonthName, formatNumber } from "../format.ts";
import { usePolling } from "../hooks.ts";
import { SERIES_VARS } from "./Chart.tsx";
import { Notice } from "./Field.tsx";
import { type Bar, GroupedBars } from "./GroupedBars.tsx";

const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
const monthName = (month: string) => formatMonthName(`2000-${month}-01`);
/** Years side by side; more are too narrow on a phone. */
const MAX_YEARS = 5;
const FIRST_YEARS = 3;

type Periods = Map<string, PeriodYield>;

/** What keeps a period from being compared, or undefined when nothing is missing. */
function noteOf(p: PeriodYield | undefined): string | undefined {
  if (!p) return undefined;
  const days = `${p.days} von ${p.calendarDays} Tagen`;
  if (p.state === "running") return `läuft noch, ${days}`;
  return p.days < p.calendarDays ? days : undefined;
}

const barOf = (p: PeriodYield | undefined, label: string, colorVar: string): Bar => ({
  label,
  colorVar,
  value: p?.energy ?? null,
  incomplete: p !== undefined && p.state !== "complete",
  note: noteOf(p),
});

const formatAxis = (wh: number, top: number) => {
  const [value, unit] = top >= 10_000_000 ? [wh / 1e6, "MWh"] : [wh / 1000, "kWh"];
  return `${formatNumber(value, value % 1 === 0 ? 0 : 1)} ${unit}`;
};

/** Yields of whole years and of months next to those of other years. */
export function HistorySection({ id, dataVersion }: { id: string; dataVersion: number }) {
  const { data, error, loading } = usePolling(
    () => api<YieldHistory>("GET", `/api/installations/${id}/history`),
    10 * 60_000,
    [id, dataVersion],
  );
  const empty = error ? (
    <Notice kind="error">{error}</Notice>
  ) : !data || data.years.length === 0 ? (
    <div className="chart-empty">{loading && !data ? "Lädt …" : "Noch keine Daten"}</div>
  ) : null;
  const periods: Periods = new Map(
    [...(data?.years ?? []), ...(data?.months ?? [])].map((p) => [p.period, p]),
  );
  const withData = (data?.years ?? []).map((y) => y.period);

  return (
    <>
      <YearComparison periods={periods} years={withData} empty={empty} />
      <MonthComparison periods={periods} years={withData} empty={empty} />
    </>
  );
}

interface Props {
  periods: Periods;
  /** Years with data, oldest first. */
  years: string[];
  /** Shown instead of the chart. */
  empty: React.ReactNode;
}

function YearComparison({ periods, years, empty }: Props) {
  /** "" is the whole year. */
  const [month, setMonth] = useState("");
  const first = Number(years[0]);
  // Years without any data keep their place, so that a gap is seen as one.
  const all = empty
    ? []
    : Array.from({ length: Number(years.at(-1)) - first + 1 }, (_, i) => String(first + i));
  const rows = all.map((year) => ({ year, value: periods.get(month ? `${year}-${month}` : year) }));
  const title = month ? `Ertrag im ${monthName(month)}` : "Jahresertrag";

  return (
    <section className="card" aria-labelledby="years-title">
      <div className="chart-head">
        <h2 id="years-title">Jahre im Vergleich</h2>
        {!empty && (
          <select aria-label="Zeitraum" value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="">Ganzes Jahr</option>
            {MONTHS.map((m) => (
              <option key={m} value={m}>
                {monthName(m)}
              </option>
            ))}
          </select>
        )}
      </div>
      {empty ??
        (rows.every((r) => !r.value) ? (
          <div className="chart-empty">Keine Daten für {monthName(month)}</div>
        ) : (
          <>
            <GroupedBars
              groups={rows.map(({ year, value }) => ({
                title: month ? `${monthName(month)} ${year}` : year,
                label: year,
                short: all.length > 7 ? `’${year.slice(2)}` : year,
                bars: [barOf(value, "", SERIES_VARS[0]!)],
              }))}
              formatValue={formatEnergy}
              formatAxis={formatAxis}
              ariaLabel={`${title} je Jahr als Balkendiagramm`}
            />
            <IncompleteNote shown={rows.map((r) => r.value)} />
            <details>
              <summary>Als Tabelle anzeigen</summary>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Jahr</th>
                      <th className="num">{title}</th>
                      <th>Gespeicherte Tage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ year, value }) => (
                      <tr key={year}>
                        <td>{year}</td>
                        <td className="num">{value ? formatEnergy(value.energy) : "–"}</td>
                        <td>{value ? (noteOf(value) ?? "alle") : "keine"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        ))}
    </section>
  );
}

function MonthComparison({ periods, years, empty }: Props) {
  /** Colour slot per selected year, null until the user changes the selection. */
  const [chosen, setChosen] = useState<Map<string, number> | null>(null);
  const slots = chosen ?? new Map(years.slice(-FIRST_YEARS).map((y, i) => [y, i]));
  const selected = years.filter((y) => slots.has(y));
  const colorOf = (year: string) => SERIES_VARS[slots.get(year)!]!;

  const toggle = (year: string) => {
    const next = new Map(slots);
    if (!next.delete(year)) {
      const used = new Set(next.values());
      next.set(
        year,
        SERIES_VARS.findIndex((_, i) => !used.has(i)),
      );
    }
    setChosen(next);
  };

  return (
    <section className="card" aria-labelledby="months-title">
      <h2 id="months-title">Monate im Vergleich</h2>
      {empty ?? (
        <>
          <div className="year-toggles" role="group" aria-label="Jahre">
            {years.map((y) => {
              const on = slots.has(y);
              return (
                <button
                  key={y}
                  type="button"
                  aria-pressed={on}
                  disabled={on ? selected.length === 1 : selected.length >= MAX_YEARS}
                  title={!on && selected.length >= MAX_YEARS ? `Höchstens ${MAX_YEARS} Jahre` : undefined}
                  onClick={() => toggle(y)}
                >
                  {on && <i className="key-rect" style={{ background: `var(${colorOf(y)})` }} />}
                  {y}
                </button>
              );
            })}
          </div>
          <GroupedBars
            groups={MONTHS.map((m) => ({
              title: monthName(m),
              label: monthName(m).slice(0, 3),
              short: monthName(m).slice(0, 1),
              bars: selected.map((y) => barOf(periods.get(`${y}-${m}`), y, colorOf(y))),
            }))}
            formatValue={formatEnergy}
            formatAxis={formatAxis}
            ariaLabel={`Monatserträge ${selected.join(", ")} als Balkendiagramm`}
          />
          <IncompleteNote shown={selected.flatMap((y) => MONTHS.map((m) => periods.get(`${y}-${m}`)))} />
          <details>
            <summary>Als Tabelle anzeigen</summary>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Monat</th>
                    {selected.map((y) => (
                      <th key={y} className="num">
                        {y}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {MONTHS.map((m) => (
                    <tr key={m}>
                      <td>{monthName(m)}</td>
                      {selected.map((y) => {
                        const p = periods.get(`${y}-${m}`);
                        const note = noteOf(p);
                        return (
                          <td key={y} className="num">
                            {p ? formatEnergy(p.energy) : "–"}
                            {note && <div className="muted">{note}</div>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

function IncompleteNote({ shown }: { shown: (PeriodYield | undefined)[] }) {
  if (!shown.some((p) => p && p.state !== "complete")) return null;
  return (
    <p className="muted bars-note">
      <i className="key-rect hatched" />
      <span>
        Schraffiert: Es fehlen Tage oder der Zeitraum läuft noch, der Ertrag ist nicht vergleichbar.
      </span>
    </p>
  );
}
