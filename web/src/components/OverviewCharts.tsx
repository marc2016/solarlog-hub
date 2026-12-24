import { type PointerEvent, useState } from "react";
import { api, type DailyYield, type LiveValues, type PowerCurve } from "../api.ts";
import { formatEnergy, formatMonthName, formatPower, formatShortDay, formatTime } from "../format.ts";
import { usePolling } from "../hooks.ts";

/** The curve shows at least these hours, so that it grows during the day. */
const FIRST_HOUR = 6;
const LAST_HOUR = 20;
const HEIGHT = 44;

/** Small charts of today and the current month. `today` is yyyy-MM-dd in the server's time zone. */
export function OverviewCharts(props: { id: string; live: LiveValues; today: string; liveDay: string }) {
  const { id, live, today } = props;
  const day = Number(today.slice(8));
  const { data, error } = usePolling(
    async () => {
      const [power, yields] = await Promise.all([
        api<PowerCurve>("GET", `/api/installations/${id}/power?date=${today}`),
        api<DailyYield>("GET", `/api/installations/${id}/yield?days=${day}`),
      ]);
      return { power, yields };
    },
    5 * 60_000,
    [id, live.dataTime, today],
  );

  if (!data)
    return (
      <p className="muted mini-note">{error ? `Diagramme nicht verfügbar: ${error}` : "Diagramme laden …"}</p>
    );

  const yieldByDay = new Map(data.yields.total);
  // The daily yield of today may be stored later than the current values.
  if (!yieldByDay.has(today) && props.liveDay === today) yieldByDay.set(today, live.totalEday);

  return (
    <div className="mini-charts">
      <PowerChart curve={data.power} />
      <MonthChart today={today} yieldByDay={yieldByDay} />
    </div>
  );
}

interface Point {
  /** Position on the x axis, 0 to 1. */
  x: number;
  value: number;
  time: string;
}

/** Hours since local midnight. */
function hourOf(iso: string): number {
  const [h, m] = formatTime(iso).split(":").map(Number) as [number, number];
  return h + m / 60;
}

function PowerChart({ curve }: { curve: PowerCurve }) {
  const [active, setActive] = useState<number | null>(null);

  const totals = new Map<string, number>();
  for (const s of curve.series) for (const [t, w] of s.points) totals.set(t, (totals.get(t) ?? 0) + w);
  const all = [...totals].sort(([a], [b]) => (a < b ? -1 : 1)).map(([time, value]) => ({ time, value }));
  const producing = all.filter((p) => p.value > 0).map((p) => hourOf(p.time));
  const from = Math.floor(Math.min(FIRST_HOUR, ...producing));
  const to = Math.ceil(Math.max(LAST_HOUR, ...producing));
  const points: Point[] = all
    .map((p) => ({ ...p, x: (hourOf(p.time) - from) / (to - from) }))
    .filter((p) => p.x >= 0 && p.x <= 1);
  const last = points.at(-1);
  if (!last)
    return (
      <div className="mini-chart">
        <div className="mini-head">
          <span>Heute</span>
        </div>
        <div className="mini-plot mini-empty">Noch keine Daten</div>
      </div>
    );

  const peak = Math.max(...points.map((p) => p.value));
  const y = (value: number) => HEIGHT - (peak > 0 ? value / peak : 0) * HEIGHT;
  const line = points.map((p) => `${(p.x * 100).toFixed(2)},${y(p.value).toFixed(2)}`).join(" L");
  const shown = active === null ? undefined : points[active];
  const dot = shown ?? last;

  const select = (e: PointerEvent) => {
    const x = position(e);
    let nearest = 0;
    points.forEach((p, i) => {
      if (Math.abs(p.x - x) < Math.abs(points[nearest]!.x - x)) nearest = i;
    });
    setActive(nearest);
  };

  return (
    <div className="mini-chart">
      <div className="mini-head">
        <span>{shown ? formatTime(shown.time) : "Heute"}</span>
        <strong>{shown ? formatPower(shown.value) : `max. ${formatPower(peak)}`}</strong>
      </div>
      <div
        className="mini-plot"
        role="img"
        aria-label={`Leistung heute, höchstens ${formatPower(peak)}`}
        onPointerDown={select}
        onPointerMove={select}
        onPointerLeave={() => setActive(null)}
      >
        <svg viewBox={`0 0 100 ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
          <path
            className="mini-area"
            d={`M${(points[0]!.x * 100).toFixed(2)},${HEIGHT} L${line} L${(last.x * 100).toFixed(2)},${HEIGHT} Z`}
          />
          <path className="mini-line" d={`M${line}`} />
        </svg>
        <span
          className="mini-dot"
          style={{ left: `${dot.x * 100}%`, top: `${(y(dot.value) / HEIGHT) * 100}%` }}
        />
      </div>
      <div className="mini-axis" aria-hidden="true">
        <span>{from} Uhr</span>
        <span>{to} Uhr</span>
      </div>
    </div>
  );
}

function MonthChart({ today, yieldByDay }: { today: string; yieldByDay: Map<string, number> }) {
  const [active, setActive] = useState<number | null>(null);
  const [year, month] = today.split("-").map(Number) as [number, number];
  const days = Array.from({ length: new Date(Date.UTC(year, month, 0)).getUTCDate() }, (_, i) => {
    const date = `${today.slice(0, 8)}${String(i + 1).padStart(2, "0")}`;
    return { date, value: yieldByDay.get(date) };
  });
  const values = days.map((d) => d.value ?? 0);
  const best = Math.max(...values);
  const sum = values.reduce((a, b) => a + b, 0);
  const shown = active === null ? undefined : days[active];
  const select = (e: PointerEvent) =>
    setActive(Math.min(days.length - 1, Math.floor(position(e) * days.length)));

  return (
    <div className="mini-chart">
      <div className="mini-head">
        <span>{shown ? formatShortDay(shown.date) : formatMonthName(today)}</span>
        <strong>
          {!shown ? formatEnergy(sum) : shown.value === undefined ? "–" : formatEnergy(shown.value)}
        </strong>
      </div>
      <div
        className="mini-plot mini-bars"
        role="img"
        aria-label={`Tageserträge im ${formatMonthName(today)}, zusammen ${formatEnergy(sum)}`}
        onPointerDown={select}
        onPointerMove={select}
        onPointerLeave={() => setActive(null)}
      >
        {days.map((d, i) => (
          <span
            key={d.date}
            className={active !== null && active !== i ? "faded" : undefined}
            style={{ height: `${best > 0 ? ((d.value ?? 0) / best) * 100 : 0}%` }}
          />
        ))}
      </div>
      <div className="mini-axis" aria-hidden="true">
        <span>1.</span>
        <span>{days.length}.</span>
      </div>
    </div>
  );
}

/** Where the pointer is within the chart, 0 to 1. */
function position(e: PointerEvent): number {
  const box = e.currentTarget.getBoundingClientRect();
  return Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
}
