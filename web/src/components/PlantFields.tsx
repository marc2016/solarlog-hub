import type { FieldErrors, Plant, WeatherNames } from "../api.ts";
import { formatDecimal } from "../format.ts";
import { Field } from "./Field.tsx";

/** The plant facts as typed; the server parses and checks them. */
export type PlantState = Record<keyof Plant, string>;

export const EMPTY_PLANT: PlantState = {
  peakPower: "",
  commissionedOn: "",
  feedInTariff: "",
  electricityPrice: "",
  selfConsumption: "",
  cost: "",
  latitude: "",
  longitude: "",
  tilt: "",
  azimuth: "",
};

export function plantState(plant: Plant | undefined): PlantState {
  const state = { ...EMPTY_PLANT };
  for (const [key, value] of Object.entries(plant ?? {}) as [keyof Plant, string | number][])
    state[key] = typeof value === "number" ? formatDecimal(value) : value;
  return state;
}

export type WeatherState = Record<keyof WeatherNames, string>;

export function PlantFields(props: {
  value: PlantState;
  weather: WeatherState;
  errors: FieldErrors;
  open: boolean;
  onChange: (value: PlantState) => void;
  onWeatherChange: (value: WeatherState) => void;
}) {
  const { value, errors, onChange } = props;
  const field = (key: keyof Plant, label: string, hint?: string) => (
    <Field id={key} label={label} hint={hint} error={errors[`plant.${key}`]}>
      <input
        id={key}
        type={key === "commissionedOn" ? "date" : "text"}
        // Phones show no minus sign on the decimal keyboard.
        inputMode={
          ["commissionedOn", "latitude", "longitude", "azimuth"].includes(key) ? undefined : "decimal"
        }
        autoComplete="off"
        value={value[key]}
        aria-invalid={errors[`plant.${key}`] ? true : undefined}
        onChange={(e) => onChange({ ...value, [key]: e.target.value })}
      />
    </Field>
  );
  const weatherField = (key: keyof WeatherNames, label: string, hint: string) => (
    <Field id={`weather-${key}`} label={label} hint={hint} error={errors[`weather.${key}`]}>
      <input
        id={`weather-${key}`}
        type="text"
        autoComplete="off"
        value={props.weather[key]}
        aria-invalid={errors[`weather.${key}`] ? true : undefined}
        onChange={(e) => props.onWeatherChange({ ...props.weather, [key]: e.target.value })}
      />
    </Field>
  );
  const failed = Object.keys(errors).some((key) => /^(plant|weather)/.test(key));

  return (
    // The key opens the section when the server refused one of its values.
    <details className="optional" key={String(failed)} open={props.open || failed}>
      <summary>Vergütung und Anlagendaten (optional)</summary>
      <div className="form">
        <p className="muted">
          Mit der Vergütung zeigt die Anlagenseite auch Beträge. Leere Felder werden nicht verwendet.
        </p>
        <div className="form-row">
          {field(
            "feedInTariff",
            "Einspeisevergütung (Cent pro kWh)",
            "Bei gestaffelten Sätzen der Durchschnitt, z. B. 8,11",
          )}
          {field("cost", "Anschaffungskosten (€)", "Zeigt, wie viel schon wieder eingespielt ist")}
        </div>
        <div className="form-row">
          {field("selfConsumption", "Eigenverbrauch (%)", "Geschätzter Anteil, leer bei Volleinspeisung")}
          {field(
            "electricityPrice",
            "Strompreis (Cent pro kWh)",
            "So viel spart eine selbst verbrauchte kWh",
          )}
        </div>
        <div className="form-row">
          {field("peakPower", "Anlagenleistung (kWp)", "Für den Vergleich mit anderen Anlagen")}
          {field("commissionedOn", "Inbetriebnahme")}
        </div>
        <p className="muted">
          Mit dem Standort zeigt die Anlagenseite das Wetter und der Hub speichert es in der Datenbank. Kommen
          Leistung, Neigung und Ausrichtung dazu, zeigt sie auch den erwarteten Ertrag und eine Prognose.
          Dafür wird der Standort, auf etwa einen Kilometer gerundet, an Open-Meteo und PVGIS gesendet. Auf
          der Anlagenseite lässt er sich auch über eine Suche auf der Karte setzen. Ihre Bilder lädt dein
          Browser von OpenStreetMap und der Landesvermessung.
        </p>
        <div className="form-row">
          {field("latitude", "Breitengrad", "z. B. 51,34")}
          {field("longitude", "Längengrad", "z. B. 9,48")}
        </div>
        <div className="form-row">
          {field("tilt", "Neigung (Grad)", "0 = flach, 90 = senkrecht")}
          {field("azimuth", "Ausrichtung (Grad)", "0 = Süden, -90 = Osten, 90 = Westen")}
        </div>
        <div className="form-row">
          {weatherField("measurement", "Messung für das Wetter", "Leer für open_meteo")}
          {weatherField("system", "Kennung beim Wetter (system)", "Leer für den Namen der Anlage")}
        </div>
      </div>
    </details>
  );
}
