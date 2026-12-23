import { useCallback, useMemo } from "react";
import { api, type Comparison } from "../api.ts";
import { formatDate, formatNumber, formatYieldPerKwp } from "../format.ts";
import { usePolling } from "../hooks.ts";
import { Chart, SERIES_VARS, type ChartSeries } from "./Chart.tsx";
import { Notice } from "./Field.tsx";

const isoDay = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);
const axis = (v: number) => formatNumber(v, v % 1 === 0 ? 0 : 1);

/** Yield per kWp next to the expected one and to other plants. */
export function ComparisonSection({ id, dataVersion }: { id: string; dataVersion: number }) {
  const { data, error, loading } = usePolling(
    () => api<{ comparison: Comparison | null }>("GET", `/api/installations/${id}/comparison`),
    30 * 60_000,
    [id, dataVersion],
  );
  const c = data?.comparison;

  const chart = useMemo(() => {
    if (!c) return null;
    const rows = c.plants.map((p) => ({ label: p.name, values: p.values }));
    if (c.expected) rows.splice(1, 0, { label: "Erwartet laut Einstrahlung", values: c.expected });
    const series: ChartSeries[] = rows
      .filter((r) => r.values.some((v) => v !== null))
      .slice(0, SERIES_VARS.length)
      .map((r, i) => ({ ...r, colorVar: SERIES_VARS[i]! }));
    return { x: c.days.map((d) => Date.parse(`${d}T12:00:00Z`) / 1000), series };
  }, [c]);
  const formatX = useCallback((s: number) => formatDate(isoDay(s)), []);
  const formatTick = useCallback((s: number) => formatDate(isoDay(s)).slice(0, 6), []);

  return (
    <section className="card" aria-labelledby="comparison-title">
      <h2 id="comparison-title">Vergleich je kWp</h2>
      {error ? (
        <Notice kind="error">{error}</Notice>
      ) : !c || !chart ? (
        <p className="muted">{loading ? "Lädt …" : "Noch keine Daten"}</p>
      ) : (
        <>
          {(c.share !== null || c.normal !== null) && (
            <div className="stats stats-4">
              {c.share !== null && (
                <div className="stat">
                  <div className="label">Anteil am erwarteten Ertrag, 30 Tage</div>
                  <div className="value">{formatNumber(c.share * 100)} %</div>
                </div>
              )}
              {c.normal !== null && (
                <div className="stat">
                  <div className="label">In diesem Monat üblich, je Tag</div>
                  <div className="value">{formatYieldPerKwp(c.normal)}</div>
                </div>
              )}
            </div>
          )}
          {c.errors.map((message) => (
            <Notice key={message} kind="warn">
              Vergleichswerte fehlen: {message}
            </Notice>
          ))}
          {chart.series.length === 0 ? (
            <div className="chart-empty">Noch keine Daten</div>
          ) : (
            <>
              <Chart
                kind="line"
                x={chart.x}
                series={chart.series}
                formatValue={formatYieldPerKwp}
                formatX={formatX}
                formatTickX={formatTick}
                formatAxis={axis}
                ariaLabel="Tagesertrag je kWp der letzten 30 Tage im Vergleich"
                height={220}
              />
              <details>
                <summary>Als Tabelle anzeigen</summary>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Tag</th>
                        {chart.series.map((s, i) => (
                          <th key={i} className="num">
                            {s.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {c.days.map((d, i) => (
                        <tr key={d}>
                          <td>{formatDate(d)}</td>
                          {chart.series.map((s, k) => (
                            <td key={k} className="num">
                              {s.values[i] == null ? "–" : formatYieldPerKwp(s.values[i])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
          {(c.expected || c.normal !== null) && (
            <p className="muted">
              Richtwerte für eine Anlage ohne Verschattung. Quellen:{" "}
              <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
                Open-Meteo
              </a>{" "}
              (CC BY 4.0),{" "}
              <a href="https://re.jrc.ec.europa.eu/pvg_tools/de/" target="_blank" rel="noreferrer">
                PVGIS
              </a>{" "}
              (© Europäische Union)
            </p>
          )}
        </>
      )}
    </section>
  );
}
