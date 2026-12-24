import { api, type Revenue } from "../api.ts";
import { formatDate, formatMoney, formatMonth, formatNumber } from "../format.ts";
import { usePolling } from "../hooks.ts";
import { Notice } from "./Field.tsx";

/** Amounts of an installation with a feed-in tariff. */
export function RevenueSection({ id, dataVersion }: { id: string; dataVersion: number }) {
  const { data, error, loading } = usePolling(
    () => api<{ revenue: Revenue | null }>("GET", `/api/installations/${id}/revenue`),
    10 * 60_000,
    [id, dataVersion],
  );
  const r = data?.revenue;
  const stat = (label: string, value: number) => (
    <div className="stat">
      <div className="label">{label}</div>
      <div className="value">{formatMoney(value)}</div>
    </div>
  );

  return (
    <section className="card" aria-labelledby="revenue-title">
      <h2 id="revenue-title">Erlös</h2>
      {error ? (
        <Notice kind="error">{error}</Notice>
      ) : !r || r.since === null ? (
        <p className="muted">{loading ? "Lädt …" : "Noch keine Daten"}</p>
      ) : (
        <>
          <div className="stats stats-4">
            {stat("Heute", r.today)}
            {stat("Dieser Monat", r.month)}
            {stat("Dieses Jahr", r.year)}
            {stat(`Seit ${formatDate(r.since)}`, r.total)}
          </div>
          {r.payback && (
            <div className="payback">
              <progress max={1} value={Math.min(1, r.payback.share)} aria-labelledby="payback-text" />
              <div id="payback-text">
                {r.payback.share >= 1
                  ? `Die Anschaffungskosten von ${formatMoney(r.payback.cost, 0)} sind eingespielt.`
                  : `${formatNumber(Math.floor(r.payback.share * 100))} % von ${formatMoney(r.payback.cost, 0)} eingespielt`}
                {r.payback.expectedOn && `, voraussichtlich ganz bis ${formatMonth(r.payback.expectedOn)}`}
              </div>
            </div>
          )}
          {r.estimated && (
            <p className="muted">Geschätzt: Der Eigenverbrauch ist ein angenommener Anteil, keine Messung.</p>
          )}
          {r.incomplete && (
            <p className="muted">
              Die gespeicherten Erträge beginnen erst am {formatDate(r.since)}, davor fehlt der Erlös.
            </p>
          )}
        </>
      )}
    </section>
  );
}
