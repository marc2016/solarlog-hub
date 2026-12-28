/** Power and voltage per string, to spot defects and shade (specs/web-ui). */
import { useCallback, useMemo, useState } from "react";
import { api, type StringCurves, type StringSeries } from "../api.ts";
import { formatDate, formatNumber, formatPower, formatTime, todayIso } from "../format.ts";
import { usePolling } from "../hooks.ts";
import { Chart, SERIES_VARS } from "./Chart.tsx";
import { Notice } from "./Field.tsx";
import { axisPower, seriesLabel } from "./PlantValues.tsx";

const HEIGHT = 220;
const formatVoltage = (v: number) => `${formatNumber(v)} V`;

/** Splits the strings into views of at most one per colour; an inverter is only split when it has to be. */
function toViews(series: StringSeries[]): { label: string; series: StringSeries[] }[] {
  const max = SERIES_VARS.length;
  const inverters = new Map<string, StringSeries[]>();
  for (const s of series) {
    const label = seriesLabel(s, uniqueInverters(series));
    inverters.set(label, [...(inverters.get(label) ?? []), s]);
  }
  const views: { names: string[]; series: StringSeries[] }[] = [];
  for (const [name, strings] of inverters)
    for (let i = 0; i < strings.length; i += max) {
      const part = strings.slice(i, i + max);
      const last = views.at(-1);
      if (last && last.series.length + part.length <= max) {
        last.names.push(name);
        last.series.push(...part);
      } else views.push({ names: [name], series: part });
    }
  return views.map(({ names, series: shown }) => {
    const [first, last] = [names[0]!, names.at(-1)!];
    if (first !== last) return { label: `${first} bis ${last}`, series: shown };
    const whole = shown.length === inverters.get(first)!.length;
    const strings = `${shown[0]!.string} bis ${shown.at(-1)!.string}`;
    return { label: whole ? first : `${first}, ${strings}`, series: shown };
  });
}

const uniqueInverters = (series: StringSeries[]) => [
  ...new Map(series.map((s) => [JSON.stringify([s.group, s.inverter]), s])).values(),
];

export function StringSection({ base, dataVersion }: { base: string; dataVersion: number }) {
  const [date, setDate] = useState(todayIso);
  const [selected, setSelected] = useState(0);
  const { data, error, loading } = usePolling(
    () => api<StringCurves>("GET", `${base}/strings?date=${date}`),
    5 * 60_000,
    [base, date, dataVersion],
  );
  const curves = data?.date === date ? data : null;

  const views = useMemo(() => toViews(curves?.series ?? []), [curves]);
  // Another day can have fewer inverters.
  const index = selected < views.length ? selected : 0;

  const chart = useMemo(() => {
    const view = views[index];
    if (!curves || !view) return null;
    const inverters = uniqueInverters(curves.series);
    const single = inverters.length === curves.series.length;
    const times = [...new Set(view.series.flatMap((s) => s.points.map(([t]) => t)))].sort();
    const lines = view.series.map((s, i) => {
      const byTime = new Map(s.points.map((p) => [p[0], p]));
      const inverter = seriesLabel(s, inverters);
      return {
        label: single ? inverter : `${inverter}, ${s.string}`,
        colorVar: SERIES_VARS[i]!,
        power: times.map((t) => byTime.get(t)?.[1] ?? null),
        voltage: times.map((t) => byTime.get(t)?.[2] ?? null),
      };
    });
    const series = (key: "power" | "voltage") =>
      lines.map(({ label, colorVar, ...values }) => ({ label, colorVar, values: values[key] }));
    return {
      x: times.map((t) => Date.parse(t) / 1000),
      times,
      lines,
      power: series("power"),
      voltage: series("voltage"),
    };
  }, [curves, views, index]);

  const formatX = useCallback((s: number) => formatTime(new Date(s * 1000).toISOString()), []);
  const day = formatDate(date);

  return (
    <section className="card" aria-labelledby="strings-title">
      <div className="chart-head">
        <h2 id="strings-title">Strings am {day}</h2>
        <div className="actions">
          {views.length > 1 && (
            <select
              aria-label="Wechselrichter der Strings"
              value={index}
              onChange={(e) => setSelected(Number(e.target.value))}
            >
              {views.map((v, i) => (
                <option key={v.label} value={i}>
                  {v.label}
                </option>
              ))}
            </select>
          )}
          <input
            type="date"
            aria-label="Datum der Strings"
            value={date}
            max={todayIso()}
            onChange={(e) => e.target.value && setDate(e.target.value)}
          />
        </div>
      </div>
      {error ? (
        <Notice kind="error">{error}</Notice>
      ) : !chart ? (
        <div className="chart-empty">
          {loading || !curves ? "Lädt …" : "Keine Werte je String für diesen Tag"}
        </div>
      ) : (
        <>
          <h3>Leistung</h3>
          <Chart
            kind="line"
            x={chart.x}
            series={chart.power}
            formatValue={formatPower}
            formatX={formatX}
            formatAxis={axisPower}
            height={HEIGHT}
            ariaLabel={`Leistung je String am ${day}`}
          />
          <h3>Spannung</h3>
          <Chart
            kind="line"
            x={chart.x}
            series={chart.voltage}
            formatValue={formatVoltage}
            formatX={formatX}
            formatAxis={formatVoltage}
            height={HEIGHT}
            ariaLabel={`Spannung je String am ${day}`}
          />
          <details>
            <summary>Strings als Tabelle anzeigen</summary>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Zeit</th>
                    {chart.lines.map((l) => (
                      <th key={l.label} className="num">
                        {l.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {chart.times.map((t, i) => (
                    <tr key={t}>
                      <td>{formatTime(t)}</td>
                      {chart.lines.map((l) => (
                        <td key={l.label} className="num">
                          {l.power[i] === null
                            ? "–"
                            : `${formatPower(l.power[i]!)} · ${formatVoltage(l.voltage[i]!)}`}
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
    </section>
  );
}
