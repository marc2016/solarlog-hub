/** Values and charts of a plant, for the installation page and the public link. */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  api,
  type DailyYield,
  type Forecast,
  type LiveValues,
  type PowerCurve,
  type Weather,
} from "../api.ts";
import {
  formatDate,
  formatDateTime,
  formatEnergy,
  formatNumber,
  formatPower,
  formatRelative,
  formatTime,
  todayIso,
} from "../format.ts";
import { usePolling } from "../hooks.ts";
import { Chart, SERIES_VARS, type ChartSeries } from "./Chart.tsx";
import { Notice } from "./Field.tsx";
import { daylight, WeatherCharts } from "./WeatherCharts.tsx";

const MAX_SERIES = SERIES_VARS.length;
const NO_GROUP = "nogroup";

export function CurrentSection({ live: lv, error }: { live: LiveValues | undefined; error: string | null }) {
  return (
    <section className="card" aria-labelledby="now-title">
      <h2 id="now-title">Aktuell</h2>
      {error ? (
        <Notice kind="error">{error}</Notice>
      ) : !lv ? (
        <p className="muted">Lädt …</p>
      ) : lv.dataTime === null ? (
        <div className="chart-empty" style={{ height: 120 }}>
          Noch keine Daten aus den letzten 24 Stunden
        </div>
      ) : (
        <div className="stats">
          <div className="stat hero">
            <div className="label">Leistung</div>
            <div className="value">{formatPower(lv.totalPac)}</div>
          </div>
          <div className="stat hero">
            <div className="label">Ertrag heute</div>
            <div className="value">{formatEnergy(lv.totalEday)}</div>
          </div>
          <div className="stat meta" style={{ gridColumn: "1 / -1" }}>
            Stand {formatDateTime(lv.dataTime)} ({formatRelative(lv.dataTime)}) · Werte aus dem letzten Import
          </div>
        </div>
      )}
    </section>
  );
}

export function InverterSection({ live: lv }: { live: LiveValues }) {
  if (lv.inverters.length === 0) return null;
  // Solar-Logs without groups tag every inverter as "nogroup".
  const hasGroups = lv.inverters.some((i) => i.group && i.group !== NO_GROUP);
  return (
    <section className="card" aria-labelledby="inv-title">
      <h2 id="inv-title">Wechselrichter</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Wechselrichter</th>
              {hasGroups && <th>Gruppe</th>}
              <th className="num">Leistung</th>
              <th className="num">Ertrag heute</th>
              <th className="num">Temperatur</th>
              <th className="num">Stand</th>
            </tr>
          </thead>
          <tbody>
            {lv.inverters.map((i) => (
              <tr key={`${i.group}|${i.inverter}`}>
                <td>{i.inverter}</td>
                {hasGroups && <td>{i.group}</td>}
                <td className="num">{formatPower(i.pac)}</td>
                <td className="num">{formatEnergy(i.eday)}</td>
                <td className="num">{i.temperature ? `${formatNumber(i.temperature)} °C` : "–"}</td>
                <td className="num">{formatTime(i.time)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Labels unique per inverter, with the group when names repeat across groups. */
export function seriesLabel(s: { inverter: string; group: string }, all: { inverter: string }[]): string {
  const dup = all.filter((o) => o.inverter === s.inverter).length > 1;
  return dup && s.group && s.group !== NO_GROUP ? `${s.inverter} (${s.group})` : s.inverter;
}

export const axisPower = (v: number) =>
  v >= 1000 ? `${formatNumber(v / 1000, v % 1000 === 0 ? 0 : 1)} kW` : `${formatNumber(v)} W`;
const axisEnergy = (v: number) => `${formatNumber(v / 1000, 0)} kWh`;

export function PowerSection(props: {
  /** API path of the plant: `/api/installations/<id>` or `/api/public/<token>`. */
  base: string;
  dataVersion: number;
  /** Changes with the location; null without one or without access to the weather. */
  position: string | null;
  forecast: Forecast | null;
}) {
  const { base, dataVersion, position, forecast } = props;
  const [date, setDate] = useState(todayIso);
  const [view, setView] = useState<"total" | "inverters">("total");
  const [curve, setCurve] = useState<PowerCurve | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const isToday = date === todayIso();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setCurve(await api<PowerCurve>("GET", `${base}/power?date=${date}`));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [base, date]);

  useEffect(() => {
    void load();
  }, [load, dataVersion]);

  // Today's curve grows with every import: refresh while it is shown.
  useEffect(() => {
    if (!isToday) return;
    const t = window.setInterval(() => void load(), 5 * 60_000);
    return () => window.clearInterval(t);
  }, [isToday, load]);

  const weather = usePolling(
    async () =>
      position
        ? (await api<{ weather: Weather | null }>("GET", `${base}/weather?date=${date}`)).weather
        : null,
    30 * 60_000,
    [base, date, position],
  );
  // While another day loads, the old weather must not stand below its curve.
  const dayWeather = weather.data?.date === date ? weather.data : null;

  const chart = useMemo(() => {
    const expected = isToday && view === "total" ? (forecast?.power ?? []) : [];
    if (!curve || curve.series.length + expected.length === 0) return null;
    const sorted = [...curve.series].sort((a, b) =>
      a.group === b.group
        ? a.inverter.localeCompare(b.inverter, "de", { numeric: true })
        : a.group.localeCompare(b.group),
    );
    const times = [...new Set([...sorted.flatMap((s) => s.points), ...expected].map(([t]) => t))].sort();
    const index = new Map(times.map((t, i) => [t, i]));
    const toValues = (series: typeof sorted) => {
      const v: (number | null)[] = times.map(() => null);
      for (const s of series)
        for (const [t, w] of s.points) {
          const i = index.get(t)!;
          v[i] = (v[i] ?? 0) + w;
        }
      return v;
    };
    let series: ChartSeries[];
    if (view === "total") {
      series = [{ label: "Gesamt", colorVar: SERIES_VARS[0]!, values: toValues(sorted), spanGaps: true }];
      if (expected.length > 0) {
        const byTime = new Map(expected);
        const values = times.map((t) => byTime.get(t) ?? null);
        series.push({ label: "Prognose", colorVar: SERIES_VARS[1]!, values, dashed: true, spanGaps: true });
      }
    } else {
      const shown = sorted.length > MAX_SERIES ? sorted.slice(0, MAX_SERIES - 1) : sorted;
      series = shown.map((s, i) => ({
        label: seriesLabel(s, sorted),
        colorVar: SERIES_VARS[i]!,
        values: toValues([s]),
      }));
      if (sorted.length > MAX_SERIES)
        series.push({
          label: `Weitere (${sorted.length - shown.length})`,
          colorVar: SERIES_VARS[MAX_SERIES - 1]!,
          values: toValues(sorted.slice(MAX_SERIES - 1)),
        });
    }
    return { x: times.map((t) => Date.parse(t) / 1000), times, series };
  }, [curve, view, isToday, forecast]);

  const xRange = useMemo<[number, number] | undefined>(() => {
    const sun = dayWeather && daylight(dayWeather);
    if (!sun) return undefined;
    if (!chart) return sun;
    return [Math.min(sun[0], chart.x[0]!), Math.max(sun[1], chart.x.at(-1)!)];
  }, [chart, dayWeather]);

  const formatX = useCallback((s: number) => formatTime(new Date(s * 1000).toISOString()), []);

  return (
    <section className="card" aria-labelledby="power-title">
      <div className="chart-head">
        <h2 id="power-title">Leistung am {formatDate(date)}</h2>
        <div className="actions">
          <div className="segmented" role="group" aria-label="Ansicht">
            <button type="button" aria-pressed={view === "total"} onClick={() => setView("total")}>
              Gesamt
            </button>
            <button type="button" aria-pressed={view === "inverters"} onClick={() => setView("inverters")}>
              Wechselrichter
            </button>
          </div>
          <label className="sr-only" htmlFor="power-date">
            Datum der Leistungskurve
          </label>
          <input
            id="power-date"
            type="date"
            value={date}
            max={todayIso()}
            onChange={(e) => e.target.value && setDate(e.target.value)}
          />
        </div>
      </div>
      {error ? (
        <Notice kind="error">{error}</Notice>
      ) : !chart ? (
        <div className="chart-empty">{loading ? "Lädt …" : "Noch keine Daten für diesen Tag"}</div>
      ) : (
        <>
          <Chart
            kind="line"
            x={chart.x}
            series={chart.series}
            xRange={xRange}
            formatValue={formatPower}
            formatX={formatX}
            formatAxis={axisPower}
            ariaLabel={`Leistungskurve am ${formatDate(date)}`}
            reloading={loading}
          />
          <details>
            <summary>Als Tabelle anzeigen</summary>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Zeit</th>
                    {chart.series.map((s) => (
                      <th key={s.label} className="num">
                        {s.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {chart.times.map((t, i) => (
                    <tr key={t}>
                      <td>{formatTime(t)}</td>
                      {chart.series.map((s) => (
                        <td key={s.label} className="num">
                          {s.values[i] === null ? "–" : formatPower(s.values[i]!)}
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
      {weather.error ? (
        <Notice kind="warn">Wetter nicht verfügbar: {weather.error}</Notice>
      ) : (
        dayWeather && xRange && <WeatherCharts weather={dayWeather} xRange={xRange} />
      )}
    </section>
  );
}

export function YieldSection({ base, dataVersion }: { base: string; dataVersion: number }) {
  const data = usePolling(() => api<DailyYield>("GET", `${base}/yield?days=30`), 10 * 60_000, [
    base,
    dataVersion,
  ]);

  const chart = useMemo(() => {
    const y = data.data;
    if (!y || y.total.length === 0) return null;
    const byDay = new Map(y.total);
    const [ty, tm, td] = todayIso().split("-").map(Number) as [number, number, number];
    const days: string[] = [];
    for (let i = y.days - 1; i >= 0; i--)
      days.push(new Date(Date.UTC(ty, tm - 1, td - i)).toISOString().slice(0, 10));
    const sum = y.total.reduce((s, [, v]) => s + v, 0);
    return {
      days,
      sum,
      x: days.map((d) => Date.parse(`${d}T12:00:00Z`) / 1000),
      series: [
        { label: "Tagesertrag", colorVar: SERIES_VARS[0]!, values: days.map((d) => byDay.get(d) ?? null) },
      ],
    };
  }, [data.data]);

  const formatX = useCallback(
    (s: number) => formatDate(new Date(s * 1000).toISOString().slice(0, 10)).slice(0, 6),
    [],
  );
  const formatXLong = useCallback(
    (s: number) => formatDate(new Date(s * 1000).toISOString().slice(0, 10)),
    [],
  );

  return (
    <section className="card" aria-labelledby="yield-title">
      <div className="chart-head">
        <h2 id="yield-title">Tagesertrag der letzten 30 Tage</h2>
        {chart && <span className="muted">Summe {formatEnergy(chart.sum)}</span>}
      </div>
      {data.error ? (
        <Notice kind="error">{data.error}</Notice>
      ) : !chart ? (
        <div className="chart-empty">{data.loading ? "Lädt …" : "Noch keine Daten"}</div>
      ) : (
        <>
          <Chart
            kind="bars"
            x={chart.x}
            series={chart.series}
            formatValue={formatEnergy}
            formatX={formatXLong}
            formatTickX={formatX}
            formatAxis={axisEnergy}
            ariaLabel="Tagesertrag der letzten 30 Tage als Balkendiagramm"
            height={220}
          />
          <details>
            <summary>Als Tabelle anzeigen</summary>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Tag</th>
                    <th className="num">Ertrag</th>
                  </tr>
                </thead>
                <tbody>
                  {chart.days.map((d, i) => (
                    <tr key={d}>
                      <td>{formatDate(d)}</td>
                      <td className="num">
                        {chart.series[0]!.values[i] == null ? "–" : formatEnergy(chart.series[0]!.values[i]!)}
                      </td>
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
