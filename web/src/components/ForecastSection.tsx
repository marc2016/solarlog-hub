import type { Forecast } from "../api.ts";
import { formatEnergy, formatShortDay } from "../format.ts";
import { Notice } from "./Field.tsx";
import { OpenMeteoSource } from "./WeatherCharts.tsx";

/** Expected yield of today and tomorrow. */
export function ForecastSection({ forecast, error }: { forecast: Forecast | null; error: string | null }) {
  return (
    <section className="card" aria-labelledby="forecast-title">
      <h2 id="forecast-title">Ertragsprognose</h2>
      {error ? (
        <Notice kind="warn">Prognose nicht verfügbar: {error}</Notice>
      ) : !forecast ? (
        <p className="muted">Lädt …</p>
      ) : (
        <div className="stats">
          {forecast.days.map(({ date, energy }, i) => (
            <div className="stat" key={date}>
              <div className="label">
                {i === 0 ? "Heute" : "Morgen"}, {formatShortDay(date)}
              </div>
              <div className="value">{energy === null ? "–" : formatEnergy(energy)}</div>
            </div>
          ))}
          <div className="stat meta" style={{ gridColumn: "1 / -1" }}>
            Richtwert ohne Verschattung und Schnee. <OpenMeteoSource />
          </div>
        </div>
      )}
    </section>
  );
}
