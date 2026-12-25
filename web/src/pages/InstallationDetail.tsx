import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useCanWrite } from "../account.ts";
import {
  api,
  ApiError,
  type Alerts,
  type DailyYield,
  type Forecast,
  type ImportStatus,
  type Installation,
  type LiveValues,
  type PowerCurve,
  type Weather,
} from "../api.ts";
import { AlertList } from "../components/AlertList.tsx";
import { Chart, SERIES_VARS, type ChartSeries } from "../components/Chart.tsx";
import { Notice } from "../components/Field.tsx";
import { BackIcon, RefreshIcon } from "../components/Icons.tsx";
import { ComparisonSection } from "../components/ComparisonSection.tsx";
import { CoverageSection } from "../components/CoverageSection.tsx";
import { HistorySection } from "../components/HistorySection.tsx";
import { RevenueSection } from "../components/RevenueSection.tsx";
import { ForecastSection } from "../components/ForecastSection.tsx";
import { StatusBadge } from "../components/StatusBadge.tsx";
import { daylight, WeatherCharts } from "../components/WeatherCharts.tsx";
import {
  formatDate,
  formatDateTime,
  formatEnergy,
  formatInterval,
  formatNumber,
  formatPower,
  formatRelative,
  formatTime,
  todayIso,
} from "../format.ts";
import { usePolling } from "../hooks.ts";
import { sourceLabel } from "./Overview.tsx";

const PlantMap = lazy(() => import("../components/PlantMap.tsx"));

const MAX_SERIES = SERIES_VARS.length;
const NO_GROUP = "nogroup";

export function InstallationDetail() {
  const { id } = useParams() as { id: string };
  const canWrite = useCanWrite();
  const location = useLocation();
  const flash = (location.state as { flash?: string } | null)?.flash;
  const [inst, setInst] = useState<Installation | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [importMsg, setImportMsg] = useState<{ kind: "warn" | "error"; text: string } | null>(null);
  const [dataVersion, setDataVersion] = useState(0);

  useEffect(() => {
    api<Installation>("GET", `/api/installations/${id}`)
      .then(setInst)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setNotFound(true);
      });
  }, [id]);

  const status = usePolling(() => api<ImportStatus>("GET", `/api/installations/${id}/status`), 30_000, [id]);
  const live = usePolling(() => api<LiveValues>("GET", `/api/installations/${id}/live`), 30_000, [
    id,
    dataVersion,
  ]);

  const alerts = usePolling(() => api<Alerts>("GET", "/api/alerts"), 60_000, [id]);

  const plant = inst?.plant;
  const position = plant?.latitude === undefined ? null : `${plant.latitude}|${plant.longitude}`;
  // The server accepts the angles only with location and power.
  const hasForecast = plant?.tilt !== undefined || plant?.roofs !== undefined;
  const forecast = usePolling(
    async () =>
      hasForecast
        ? (await api<{ forecast: Forecast | null }>("GET", `/api/installations/${id}/forecast`)).forecast
        : null,
    30 * 60_000,
    [id, hasForecast, position],
  );

  // While an import runs, poll the status quickly; when it ends, reload the data.
  const running = status.data?.running ?? false;
  const { refresh: refreshStatus } = status;
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => void refreshStatus(), 1500);
    return () => {
      window.clearInterval(t);
      setDataVersion((v) => v + 1);
    };
  }, [running, refreshStatus]);

  const importNow = async () => {
    setImportMsg(null);
    try {
      await api("POST", `/api/installations/${id}/import`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409)
        setImportMsg({ kind: "warn", text: "Für diese Anlage läuft bereits ein Import." });
      else setImportMsg({ kind: "error", text: (err as Error).message });
    }
    await refreshStatus();
  };

  if (notFound)
    return (
      <Notice kind="error">
        Diese Anlage gibt es nicht (mehr). Zurück zur <Link to="/">Übersicht</Link>.
      </Notice>
    );
  if (!inst) return <p className="muted">Lädt …</p>;

  const st = status.data;
  const lv = live.data;
  // Solar-Logs without groups tag every inverter as "nogroup".
  const hasGroups = lv?.inverters.some((i) => i.group && i.group !== NO_GROUP) ?? false;

  return (
    <div className="stack">
      <div>
        <Link to="/" className="back">
          <BackIcon /> Übersicht
        </Link>
        <div className="page-head">
          <div>
            <h1>{inst.name}</h1>
            <div className="sub">{sourceLabel(inst)}</div>
          </div>
          {canWrite && (
            <div className="actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void importNow()}
                disabled={running}
              >
                <RefreshIcon spinning={running} /> {running ? "Import läuft …" : "Jetzt importieren"}
              </button>
              <Link to={`/installations/${id}/edit`} className="btn">
                Bearbeiten
              </Link>
            </div>
          )}
        </div>
      </div>
      {flash && <Notice kind="ok">{flash}</Notice>}
      {importMsg && <Notice kind={importMsg.kind}>{importMsg.text}</Notice>}

      <AlertList alerts={(alerts.data?.alerts ?? []).filter((a) => a.installationId === id)} linked={false} />

      <div className="grid-2">
        <section className="card" aria-labelledby="now-title">
          <h2 id="now-title">Aktuell</h2>
          {live.error ? (
            <Notice kind="error">{live.error}</Notice>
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
                Stand {formatDateTime(lv.dataTime)} ({formatRelative(lv.dataTime)}) · Werte aus dem letzten
                Import
              </div>
            </div>
          )}
        </section>

        <section className="card" aria-labelledby="status-title">
          <div className="chart-head">
            <h2 id="status-title">Import</h2>
            <StatusBadge status={st} />
          </div>
          {st && (
            <dl className="kv">
              <dt>Letzter Import</dt>
              <dd>
                {st.lastRun
                  ? `${formatDateTime(st.lastRun.finishedAt)} (${formatRelative(st.lastRun.finishedAt)})`
                  : "Noch keiner"}
              </dd>
              {st.lastRun?.result === "success" && (
                <>
                  <dt>Ergebnis</dt>
                  <dd>
                    {st.lastRun.filesRead} Dateien gelesen, {formatNumber(st.lastRun.pointsWritten)} Punkte
                    geschrieben
                  </dd>
                </>
              )}
              {st.lastRun?.result === "error" && (
                <>
                  <dt>Fehler</dt>
                  <dd className="err-text" role="alert">
                    {st.lastRun.error}
                  </dd>
                  <dt>Letzter Erfolg</dt>
                  <dd>{formatDateTime(st.lastSuccessAt)}</dd>
                </>
              )}
              {st.lastRun && st.lastRun.databases.length > 1 && (
                <>
                  <dt>Datenbanken</dt>
                  <dd>
                    <ul className="plain-list">
                      {st.lastRun.databases.map((d) => (
                        <li key={d.id} className={d.error ? "err-text" : undefined}>
                          {d.name}: {d.error ?? `${formatNumber(d.pointsWritten)} Punkte geschrieben`}
                        </li>
                      ))}
                    </ul>
                  </dd>
                </>
              )}
              <dt>Letzter Datensatz</dt>
              <dd>{formatDateTime(st.lastRun?.lastRecordAt)}</dd>
              <dt>Nächster Import</dt>
              <dd>
                {inst.enabled
                  ? `${formatDateTime(st.nextRunAt)} · alle ${formatInterval(inst.intervalSeconds)}`
                  : "Deaktiviert"}
              </dd>
            </dl>
          )}
        </section>
      </div>

      {(position || canWrite) && (
        <Suspense>
          <PlantMap
            key={id}
            installation={inst}
            onSaved={(saved) => {
              setInst(saved);
              setDataVersion((v) => v + 1);
            }}
          />
        </Suspense>
      )}
      {inst.plant?.feedInTariff !== undefined && <RevenueSection id={id} dataVersion={dataVersion} />}
      {hasForecast && <ForecastSection forecast={forecast.data ?? null} error={forecast.error} />}
      <PowerSection id={id} dataVersion={dataVersion} position={position} forecast={forecast.data ?? null} />
      <YieldSection id={id} dataVersion={dataVersion} />
      <HistorySection key={id} id={id} dataVersion={dataVersion} />
      {inst.plant?.peakPower !== undefined && <ComparisonSection id={id} dataVersion={dataVersion} />}
      <CoverageSection id={id} dataVersion={dataVersion} />

      {lv && lv.inverters.length > 0 && (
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
      )}
    </div>
  );
}

/** Labels unique per inverter, with the group when names repeat across groups. */
function seriesLabel(s: { inverter: string; group: string }, all: { inverter: string }[]): string {
  const dup = all.filter((o) => o.inverter === s.inverter).length > 1;
  return dup && s.group && s.group !== NO_GROUP ? `${s.inverter} (${s.group})` : s.inverter;
}

const axisPower = (v: number) =>
  v >= 1000 ? `${formatNumber(v / 1000, v % 1000 === 0 ? 0 : 1)} kW` : `${formatNumber(v)} W`;
const axisEnergy = (v: number) => `${formatNumber(v / 1000, 0)} kWh`;

function PowerSection(props: {
  id: string;
  dataVersion: number;
  /** Changes with the location; null without one. */
  position: string | null;
  forecast: Forecast | null;
}) {
  const { id, dataVersion, position, forecast } = props;
  const [date, setDate] = useState(todayIso);
  const [view, setView] = useState<"total" | "inverters">("total");
  const [curve, setCurve] = useState<PowerCurve | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const isToday = date === todayIso();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setCurve(await api<PowerCurve>("GET", `/api/installations/${id}/power?date=${date}`));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [id, date]);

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
        ? (await api<{ weather: Weather | null }>("GET", `/api/installations/${id}/weather?date=${date}`))
            .weather
        : null,
    30 * 60_000,
    [id, date, position],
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

function YieldSection({ id, dataVersion }: { id: string; dataVersion: number }) {
  const data = usePolling(
    () => api<DailyYield>("GET", `/api/installations/${id}/yield?days=30`),
    10 * 60_000,
    [id, dataVersion],
  );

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
