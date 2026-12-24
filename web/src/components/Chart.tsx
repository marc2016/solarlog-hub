import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { timeZone } from "../format.ts";

export interface ChartSeries {
  label: string;
  /** CSS variable name, e.g. "--series-1" */
  colorVar: string;
  /** y values aligned with `x` (null = gap) */
  values: (number | null)[];
  dashed?: boolean;
  /** Draws the line across gaps, for series that do not have a value at every x. */
  spanGaps?: boolean;
}

interface Props {
  kind: "line" | "bars";
  /** unix seconds */
  x: number[];
  series: ChartSeries[];
  /** First and last x to show, for charts that share a time axis (unix seconds). */
  xRange?: [number, number];
  /** Fixed end of the y axis; otherwise it follows the values. */
  yMax?: number;
  height?: number;
  formatValue: (v: number) => string;
  /** tooltip title for an x value */
  formatX: (unixSeconds: number) => string;
  /** x-axis tick label (defaults to formatX) */
  formatTickX?: (unixSeconds: number) => string;
  /** y-axis tick formatter */
  formatAxis: (v: number) => string;
  ariaLabel: string;
  reloading?: boolean;
}

const css = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";

/** Tooltip plugin: crosshair readout listing every series at the cursor's x. */
function tooltipPlugin(props: Pick<Props, "formatValue" | "formatX" | "series">): uPlot.Plugin {
  let tip: HTMLDivElement;
  return {
    hooks: {
      init: (u) => {
        tip = document.createElement("div");
        tip.className = "tooltip";
        tip.style.display = "none";
        u.over.appendChild(tip);
        u.over.addEventListener("mouseleave", () => (tip.style.display = "none"));
      },
      setCursor: (u) => {
        const idx = u.cursor.idx;
        if (idx === null || idx === undefined || u.cursor.left === undefined || u.cursor.left < 0) {
          tip.style.display = "none";
          return;
        }
        tip.replaceChildren();
        const title = document.createElement("div");
        title.className = "t-title";
        title.textContent = props.formatX(u.data[0][idx]!);
        tip.appendChild(title);
        props.series.forEach((s, i) => {
          const v = u.data[i + 1]?.[idx];
          const row = document.createElement("div");
          row.className = "t-row";
          const key = document.createElement("span");
          key.className = "key-line";
          key.style.background = css(s.colorVar);
          const strong = document.createElement("strong");
          strong.textContent = v === null || v === undefined ? "–" : props.formatValue(v);
          const label = document.createElement("span");
          label.textContent = s.label;
          row.append(key, strong, label);
          tip.appendChild(row);
        });
        tip.style.display = "block";
        const left = u.cursor.left;
        const top = u.cursor.top ?? 0;
        const w = tip.offsetWidth;
        const overWidth = u.over.clientWidth;
        tip.style.left = `${left + 14 + w > overWidth ? Math.max(0, left - w - 14) : left + 14}px`;
        tip.style.top = `${Math.max(0, top - 10)}px`;
      },
    },
  };
}

/** uPlot wrapper that redraws on data/size/theme changes. */
export function Chart(props: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const height = props.height ?? 260;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let plot: uPlot | undefined;

    const build = () => {
      plot?.destroy();
      const grid = { stroke: css("--grid"), width: 1 };
      const axis = {
        stroke: css("--text-2"),
        grid,
        ticks: { stroke: css("--axis"), width: 1, size: 4 },
        font: "12px system-ui, sans-serif",
      };
      const bars =
        props.kind === "bars" ? uPlot.paths.bars!({ size: [0.7, 48], radius: 0.15, gap: 2 }) : undefined;
      const opts: uPlot.Options = {
        width: el.clientWidth,
        height,
        tzDate: (ts) => uPlot.tzDate(new Date(ts * 1000), timeZone()),
        legend: { show: false },
        cursor: {
          y: false,
          points: { size: 8, width: 2 },
          drag: { x: false, y: false },
        },
        scales: {
          x: {
            time: true,
            // bars: half a slot of padding so the first and last bar are not cut off
            range: props.xRange
              ? () => props.xRange!
              : props.kind === "bars"
                ? (_u, min, max) => {
                    const pad = props.x.length > 1 ? (props.x[1]! - props.x[0]!) / 2 : 43_200;
                    return [min - pad, max + pad];
                  }
                : undefined,
          },
          y: { range: (_u, _min, max) => [0, props.yMax ?? (max > 0 ? max * 1.08 : 1)] },
        },
        axes: [
          {
            ...axis,
            values: (_u, splits) => splits.map((s) => (props.formatTickX ?? props.formatX)(s)),
            space: 70,
          },
          { ...axis, values: (_u, splits) => splits.map((s) => props.formatAxis(s)), size: 64 },
        ],
        series: [
          {},
          ...props.series.map((s) => ({
            label: s.label,
            stroke: css(s.colorVar),
            width: props.kind === "line" ? 2 : 0,
            dash: s.dashed ? [6, 4] : undefined,
            fill: props.kind === "bars" ? css(s.colorVar) : undefined,
            paths: bars,
            points: { show: false },
            spanGaps: s.spanGaps ?? false,
          })),
        ],
        plugins: [tooltipPlugin(props)],
      };
      plot = new uPlot(opts, [props.x, ...props.series.map((s) => s.values)] as uPlot.AlignedData, el);
    };
    build();

    const ro = new ResizeObserver(() => plot?.setSize({ width: el.clientWidth, height }));
    ro.observe(el);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", build);
    return () => {
      ro.disconnect();
      mq.removeEventListener("change", build);
      plot?.destroy();
    };
  }, [
    props.x,
    props.series,
    props.kind,
    props.xRange,
    props.yMax,
    height,
    props.formatValue,
    props.formatX,
    props.formatTickX,
    props.formatAxis,
  ]);

  return (
    <>
      <div
        ref={ref}
        className={`chart${props.reloading ? " reloading" : ""}`}
        role="img"
        aria-label={props.ariaLabel}
      />
      {props.series.length >= 2 && (
        <div className="legend">
          {props.series.map((s) => (
            <span key={s.label}>
              <i
                className={props.kind === "bars" ? "key-rect" : "key-line"}
                style={{ background: `var(${s.colorVar})` }}
              />
              {s.label}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

export const SERIES_VARS = [
  "--series-1",
  "--series-2",
  "--series-3",
  "--series-4",
  "--series-5",
  "--series-6",
  "--series-7",
  "--series-8",
];
