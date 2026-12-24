import { useCallback, useMemo } from "react";
import type { Weather } from "../api.ts";
import { formatDate, formatNumber, formatTime } from "../format.ts";
import { Chart } from "./Chart.tsx";
import { Notice } from "./Field.tsx";

type Hour = Weather["hours"][number];

const HEIGHT = 120;
const seconds = (h: Hour) => Date.parse(h.time) / 1000;
/** Direct and diffuse radiation together. */
const radiation = (h: Hour) =>
  h.directRadiation === null || h.diffuseRadiation === null ? null : h.directRadiation + h.diffuseRadiation;
const formatRadiation = (v: number) => `${formatNumber(v)} W/m²`;
const formatPercent = (v: number) => `${formatNumber(v)} %`;
const axisRadiation = (v: number) => formatNumber(v);
const orDash = (v: number | null, format: (v: number) => string) => (v === null ? "–" : format(v));

const sunny = (weather: Weather) => weather.hours.filter((h) => (radiation(h) ?? 0) > 0);

/** From the first to the last hour with sunlight, in unix seconds. */
export function daylight(weather: Weather): [number, number] | null {
  const hours = sunny(weather);
  if (hours.length === 0) return null;
  return [seconds(hours[0]!) - 3600, seconds(hours.at(-1)!)];
}

/** Radiation and clouds of a day, on the time axis of the power curve above. */
export function WeatherCharts({ weather, xRange }: { weather: Weather; xRange: [number, number] }) {
  const data = useMemo(() => {
    const hours = weather.hours.filter((h) => seconds(h) >= xRange[0] && seconds(h) <= xRange[1]);
    const light = sunny(weather);
    const clouds = light.flatMap((h) => h.cloudCover ?? []);
    return {
      hours,
      x: hours.map(seconds),
      radiation: [{ label: "Sonnenstrahlung", colorVar: "--series-4", values: hours.map(radiation) }],
      clouds: [{ label: "Bewölkung", colorVar: "--text-2", values: hours.map((h) => h.cloudCover) }],
      // The mean of an hour in W/m² is also its energy in Wh/m².
      energy: light.reduce((sum, h) => sum + radiation(h)!, 0) / 1000,
      cover: clouds.length > 0 ? clouds.reduce((a, b) => a + b, 0) / clouds.length : null,
    };
  }, [weather, xRange]);
  const formatX = useCallback((s: number) => formatTime(new Date(s * 1000).toISOString()), []);
  const day = formatDate(weather.date);

  return (
    <div className="weather">
      <h3>
        Sonnenstrahlung in W/m²{" "}
        <span className="muted">{formatNumber(data.energy, 1)} kWh/m² am ganzen Tag</span>
      </h3>
      <Chart
        kind="line"
        x={data.x}
        xRange={xRange}
        series={data.radiation}
        formatValue={formatRadiation}
        formatX={formatX}
        formatAxis={axisRadiation}
        height={HEIGHT}
        ariaLabel={`Sonnenstrahlung am ${day}`}
      />
      <h3>
        Bewölkung{" "}
        {data.cover !== null && <span className="muted">tagsüber im Mittel {formatPercent(data.cover)}</span>}
      </h3>
      <Chart
        kind="line"
        x={data.x}
        xRange={xRange}
        series={data.clouds}
        formatValue={formatPercent}
        formatX={formatX}
        formatAxis={formatPercent}
        yMax={100}
        height={HEIGHT}
        ariaLabel={`Bewölkung am ${day}`}
      />
      <details>
        <summary>Wetter als Tabelle anzeigen</summary>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Zeit</th>
                <th className="num">Bewölkung</th>
                <th className="num">Direkte Strahlung</th>
                <th className="num">Diffuse Strahlung</th>
              </tr>
            </thead>
            <tbody>
              {data.hours.map((h) => (
                <tr key={h.time}>
                  <td>{formatTime(h.time)}</td>
                  <td className="num">{orDash(h.cloudCover, formatPercent)}</td>
                  <td className="num">{orDash(h.directRadiation, formatRadiation)}</td>
                  <td className="num">{orDash(h.diffuseRadiation, formatRadiation)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      {weather.storeError && (
        <Notice kind="warn">Das Wetter ließ sich nicht speichern: {weather.storeError}</Notice>
      )}
      <p className="muted">
        <OpenMeteoSource />
      </p>
    </div>
  );
}

export const OpenMeteoSource = () => (
  <>
    Quelle:{" "}
    <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
      Open-Meteo
    </a>{" "}
    (CC BY 4.0)
  </>
);
