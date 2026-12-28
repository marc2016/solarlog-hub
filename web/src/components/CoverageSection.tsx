import { useState } from "react";
import { useCanWrite } from "../account.ts";
import { api, type Coverage, type DayCounts, type ImportStatus, type LastRefill } from "../api.ts";
import {
  formatDate,
  formatDateTime,
  formatDayOf,
  formatDays,
  formatDayShare,
  formatMonth,
  formatNumber,
  formatTime,
} from "../format.ts";
import { usePolling } from "../hooks.ts";
import { Notice } from "./Field.tsx";
import { RefreshIcon } from "./Icons.tsx";

const SHOWN = 8;
const MAX_LISTED = 200;
const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];

type MonthState = "full" | "gaps" | "yield" | "empty";
const LEGEND: [MonthState, string][] = [
  ["full", "Vollständig"],
  ["gaps", "Mit Lücken (Zahl der Tage)"],
  ["empty", "Keine Daten"],
  ["yield", "Tage nur mit Tagesertrag"],
];

function stateOf(m: DayCounts): MonthState {
  if (m.missing === m.days) return "empty";
  if (m.missing + m.interrupted > 0) return "gaps";
  return m.yieldOnly > 0 ? "yield" : "full";
}

function describe(m: DayCounts): string {
  const parts = [
    m.missing > 0 && `${formatDays(m.missing)} ohne Daten`,
    m.interrupted > 0 && `${formatDays(m.interrupted)} mit Unterbrechung`,
    m.yieldOnly > 0 && `${formatDays(m.yieldOnly)} nur mit Tagesertrag`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : "vollständig";
}

/** Since when data is stored, and what is missing. */
export function CoverageSection(props: {
  id: string;
  dataVersion: number;
  status: ImportStatus | undefined;
  /** Gets the status right after a refill was started. */
  onStarted: (status: ImportStatus) => void;
}) {
  const { id, dataVersion, status, onStarted } = props;
  const canWrite = useCanWrite();
  const [startError, setStartError] = useState<string | null>(null);
  const { data, error, loading } = usePolling(
    () => api<Coverage>("GET", `/api/installations/${id}/coverage`),
    30 * 60_000,
    [id, dataVersion],
  );
  const refill = async () => {
    setStartError(null);
    try {
      onStarted(await api<ImportStatus>("POST", `/api/installations/${id}/refill`));
    } catch (err) {
      setStartError((err as Error).message);
    }
  };
  const refilling = status?.refilling ?? false;
  const hasGaps = data !== undefined && (data.gaps.length > 0 || data.interruptions.length > 0);
  return (
    <section className="card" aria-labelledby="coverage-title">
      <div className="chart-head">
        <h2 id="coverage-title">Datenbestand</h2>
        {canWrite && (hasGaps || refilling) && (
          <button
            type="button"
            className="btn"
            onClick={() => void refill()}
            disabled={status?.running ?? true}
            title="Liest die Dateien der Tage mit Lücken noch einmal, sofern es sie noch gibt"
          >
            <RefreshIcon spinning={refilling} /> {refilling ? "Lücken werden geladen …" : "Lücken nachladen"}
          </button>
        )}
      </div>
      {startError && (
        <div className="coverage-result">
          <Notice kind="error">{startError}</Notice>
        </div>
      )}
      {!startError && !refilling && status?.lastRefill && <RefillResult refill={status.lastRefill} />}
      {error ? (
        <Notice kind="error">{error}</Notice>
      ) : !data || data.since === null ? (
        <p className="muted">{loading ? "Lädt …" : "Noch keine Daten"}</p>
      ) : (
        <Content coverage={data} />
      )}
    </section>
  );
}

function RefillResult({ refill: r }: { refill: LastRefill }) {
  const lines =
    r.databases.length === 0
      ? [r.error ?? ""]
      : r.databases.map((d) => (r.databases.length > 1 ? `${d.name}: ` : "") + describeRefill(d));
  if (r.filesFailed > 0)
    lines.push(
      r.filesFailed === 1
        ? "1 Datei konnte nicht gelesen werden."
        : `${formatNumber(r.filesFailed)} Dateien konnten nicht gelesen werden.`,
    );
  const kind = r.error !== null ? "error" : r.filesFailed > 0 ? "warn" : "ok";
  return (
    <div className="coverage-result">
      <Notice kind={kind}>
        <div>
          {r.error === null ? "Lücken nachgeladen" : "Nachladen fehlgeschlagen"} (
          {formatDateTime(r.finishedAt)})
          {lines.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>
      </Notice>
    </div>
  );
}

function describeRefill(d: LastRefill["databases"][number]): string {
  if (d.error !== null) return d.error;
  if (d.gapDays === 0) return "Es gab keine Lücken.";
  if (d.filledDays === 0)
    return d.gapDays === 1
      ? "Für den Tag mit Lücken gibt es keine weiteren Daten."
      : `Für die ${formatNumber(d.gapDays)} Tage mit Lücken gibt es keine weiteren Daten.`;
  if (d.gapDays === 1) return "Am Tag mit Lücken wurden Daten ergänzt.";
  return `An ${formatNumber(d.filledDays)} von ${formatNumber(d.gapDays)} Tagen mit Lücken wurden Daten ergänzt.`;
}

function Content({ coverage: c }: { coverage: Coverage }) {
  const { total } = c;
  const yieldsFirst = c.firstYield !== null && c.firstYield === c.since && total.yieldOnly > 0;
  const missingRanges = c.gaps.filter((g) => g.kind === "missing").length;
  return (
    <>
      <div className="stats stats-4">
        <div className="stat">
          <div className="label">Erster Datensatz</div>
          <div className="value">{formatDate(c.since!)}</div>
          {yieldsFirst && (
            <div className="meta">
              {c.firstRecord
                ? `Tageserträge, Minutenwerte ab ${formatDayOf(c.firstRecord)}`
                : "Nur Tageserträge"}
            </div>
          )}
          {!yieldsFirst && c.firstRecord && <div className="meta">{formatTime(c.firstRecord)} Uhr</div>}
        </div>
        {c.lastRecord && (
          <div className="stat">
            <div className="label">Letzter Datensatz</div>
            <div className="value">{formatDayOf(c.lastRecord)}</div>
            <div className="meta">{formatTime(c.lastRecord)} Uhr</div>
          </div>
        )}
        {total.days > 0 && (
          <>
            <div className="stat">
              <div className="label">Tage mit Daten</div>
              <div className="value">{formatDayShare(total.days, total.missing)}</div>
              <div className="meta">
                {formatNumber(total.days - total.missing)} von {formatDays(total.days)}
              </div>
            </div>
            <div className="stat">
              <div className="label">Fehlende Tage</div>
              <div className="value">{formatNumber(total.missing)}</div>
              {missingRanges > 0 && (
                <div className="meta">
                  {missingRanges === 1 ? "in 1 Lücke" : `in ${formatNumber(missingRanges)} Lücken`}
                </div>
              )}
            </div>
          </>
        )}
      </div>
      {total.days > 0 && (
        <>
          <MonthGrid months={c.months} />
          {c.gaps.length === 0 && total.interrupted === 0 && <p className="muted">Es gibt keine Lücken.</p>}
          <Gaps gaps={c.gaps} />
          <Interruptions interruptions={c.interruptions} days={total.interrupted} />
        </>
      )}
      <p className="muted coverage-note">
        Gezählt wird bis gestern. Nächte sind keine Lücken. Ein Tag fehlt, wenn kein Wechselrichter einen Wert
        hat.
      </p>
    </>
  );
}

function MonthGrid({ months }: { months: Coverage["months"] }) {
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const first = Number(months[0]!.month.slice(0, 4));
  const last = Number(months.at(-1)!.month.slice(0, 4));
  const years = Array.from({ length: last - first + 1 }, (_, i) => last - i);
  const states = new Set(months.map(stateOf));
  return (
    <>
      <table className="coverage-grid" aria-label="Gespeicherte Daten je Monat">
        <thead>
          <tr>
            <th scope="col">Jahr</th>
            {MONTHS.map((name) => (
              <th key={name} scope="col" aria-label={name}>
                <span className="wide">{name}</span>
                <span className="narrow">{name[0]}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {years.map((year) => (
            <tr key={year}>
              <th scope="row">{year}</th>
              {MONTHS.map((name, i) => {
                const key = `${year}-${String(i + 1).padStart(2, "0")}`;
                const m = byMonth.get(key);
                if (!m) return <td key={name} />;
                const state = stateOf(m);
                const text = `${formatMonth(`${key}-01`)}: ${describe(m)}`;
                return (
                  <td key={name}>
                    <div className={`month month-${state}`} title={text}>
                      <span aria-hidden="true">
                        {state === "gaps" ? m.missing + m.interrupted : state === "empty" ? "×" : ""}
                      </span>
                      <span className="sr-only">{text}</span>
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="legend">
        {LEGEND.filter(([state]) => states.has(state)).map(([state, label]) => (
          <span key={state}>
            <span className={`key-rect month-${state}`} />
            {label}
          </span>
        ))}
      </div>
    </>
  );
}

function Gaps({ gaps }: { gaps: Coverage["gaps"] }) {
  if (gaps.length === 0) return null;
  const table = (rows: Coverage["gaps"]) => (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Zeitraum</th>
            <th className="num">Dauer</th>
            <th>Was fehlt</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((g) => (
            <tr key={g.from}>
              <td>{g.from === g.to ? formatDate(g.from) : `${formatDate(g.from)} – ${formatDate(g.to)}`}</td>
              <td className="num">{formatDays(g.days)}</td>
              <td>{g.kind === "missing" ? "Alle Daten" : "Minutenwerte"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  const rest = gaps.slice(SHOWN, SHOWN + MAX_LISTED);
  return (
    <div className="coverage-list">
      <h3>Lücken</h3>
      {table(gaps.slice(0, SHOWN))}
      {rest.length > 0 && (
        <details>
          <summary>{formatNumber(gaps.length - SHOWN)} ältere anzeigen</summary>
          {table(rest)}
          <Omitted count={gaps.length - SHOWN - rest.length} />
        </details>
      )}
    </div>
  );
}

function Interruptions(props: { interruptions: Coverage["interruptions"]; days: number }) {
  const { interruptions, days } = props;
  if (interruptions.length === 0) return null;
  const rows = interruptions.slice(0, MAX_LISTED);
  return (
    <details>
      <summary>Unterbrechungen tagsüber ab zwei Stunden: {formatDays(days)}</summary>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Tag</th>
              <th>Keine Werte</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.from}>
                <td>{formatDayOf(r.from)}</td>
                <td>
                  etwa {formatTime(r.from)} – {formatTime(r.to)} Uhr
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Omitted count={interruptions.length - rows.length} />
    </details>
  );
}

const Omitted = ({ count }: { count: number }) =>
  count > 0 ? <p className="muted">{formatNumber(count)} noch ältere sind nicht aufgeführt.</p> : null;
