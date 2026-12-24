import { type CSSProperties, type PointerEvent, useState } from "react";

export interface Bar {
  label: string;
  /** CSS variable name, e.g. "--series-1" */
  colorVar: string;
  /** null = no data */
  value: number | null;
  /** Drawn hatched: not comparable with the others. */
  incomplete?: boolean;
  /** Shown after the value in the tooltip. */
  note?: string;
}
export interface BarGroup {
  /** Tooltip title. */
  title: string;
  /** Below the group; `short` replaces it on a phone. */
  label: string;
  short?: string;
  bars: Bar[];
}

const TICKS = 4;

/** The smallest of 1, 2, 2.5 or 5 times a power of ten that needs at most `TICKS` steps. */
function tickStep(max: number): number {
  const raw = max / TICKS;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((f) => f * power).find((step) => step >= raw * (1 - 1e-9))!;
}

const barStyle = (colorVar: string, height?: string) =>
  ({ "--bar": `var(${colorVar})`, height }) as CSSProperties;

/** Bars in categories, side by side within each group. The tooltip lists the whole group. */
export function GroupedBars(props: {
  groups: BarGroup[];
  formatValue: (v: number) => string;
  /** `top` is the end of the axis, so that all labels can share one unit. */
  formatAxis: (v: number, top: number) => string;
  ariaLabel: string;
  height?: number;
}) {
  const { groups, height = 220 } = props;
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(0, ...groups.flatMap((g) => g.bars.map((b) => b.value ?? 0)));
  const step = max > 0 ? tickStep(max) : 1;
  const top = max > 0 ? Math.ceil(max / step - 1e-9) * step : 1;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);

  const select = (e: PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.floor(((e.clientX - box.left) / box.width) * groups.length);
    setActive(Math.min(groups.length - 1, Math.max(0, i)));
  };
  const shown = active === null ? undefined : groups[active];
  const onRight = active !== null && (active + 0.5) / groups.length > 0.5;

  return (
    <div className="bars-chart" role="img" aria-label={props.ariaLabel}>
      <div className="bars-axis" style={{ height }}>
        {ticks.map((t) => (
          <span key={t} style={{ transform: `translateY(${(1 - t / top) * height}px)` }}>
            {props.formatAxis(t, top)}
          </span>
        ))}
      </div>
      <div
        className="bars-plot"
        style={{ height }}
        onPointerDown={select}
        onPointerMove={select}
        onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}
      >
        {ticks.map((t) => (
          <div
            key={t}
            className={t === 0 ? "bars-line base" : "bars-line"}
            style={{ top: (1 - t / top) * height }}
          />
        ))}
        {groups.map((g, i) => (
          <div key={g.title} className={i === active ? "bars-group active" : "bars-group"}>
            {g.bars.map((b) => (
              <i
                key={b.label}
                className={b.value === null ? "none" : b.incomplete ? "hatched" : undefined}
                style={barStyle(b.colorVar, `${((b.value ?? 0) / top) * 100}%`)}
              />
            ))}
          </div>
        ))}
        {shown && (
          <div
            className="tooltip"
            style={{
              top: 0,
              [onRight ? "right" : "left"]:
                `${(onRight ? 1 - active! / groups.length : (active! + 1) / groups.length) * 100}%`,
            }}
          >
            <div className="t-title">{shown.title}</div>
            {shown.bars.map((b) => (
              <div key={b.label} className="t-row">
                <i
                  className={b.incomplete ? "key-rect hatched" : "key-rect"}
                  style={b.incomplete ? barStyle(b.colorVar) : { background: `var(${b.colorVar})` }}
                />
                <strong>{b.value === null ? "–" : props.formatValue(b.value)}</strong>
                <span>{[b.label, b.note].filter(Boolean).join(", ")}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="bars-labels" aria-hidden="true">
        {groups.map((g) => (
          <span key={g.title}>
            <span className="wide">{g.label}</span>
            <span className="narrow">{g.short ?? g.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
