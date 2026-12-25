import { useEffect, useState } from "react";
import type { FieldErrors, Plant, Roof, WeatherNames } from "../api.ts";
import { formatDecimal } from "../format.ts";
import { Field, Notice } from "./Field.tsx";

/** The plant facts as typed; the server parses and checks them. */
type FactKey = Exclude<keyof Plant, keyof Roof | "roofs">;
type RoofState = Record<keyof Roof, string>;
/** At least one roof; a single one holds power, tilt and azimuth of the plant. */
export type PlantState = Record<FactKey, string> & { roofs: RoofState[] };

/** Same limit as in src/config/plant.ts. */
const MAX_ROOFS = 10;
const EMPTY_ROOF: RoofState = { peakPower: "", tilt: "", azimuth: "" };

export const EMPTY_PLANT: PlantState = {
  commissionedOn: "",
  feedInTariff: "",
  electricityPrice: "",
  selfConsumption: "",
  cost: "",
  latitude: "",
  longitude: "",
  roofs: [EMPTY_ROOF],
};

export function plantState(plant: Plant | undefined): PlantState {
  const { roofs, peakPower, tilt, azimuth, ...facts } = plant ?? {};
  const text = (value: number | undefined) => (value === undefined ? "" : formatDecimal(value));
  const state: PlantState = {
    ...EMPTY_PLANT,
    roofs: (roofs ?? [{ peakPower, tilt, azimuth }]).map((r) => ({
      peakPower: text(r.peakPower),
      tilt: text(r.tilt),
      azimuth: text(r.azimuth),
    })),
  };
  for (const [key, value] of Object.entries(facts) as [FactKey, string | number][])
    state[key] = typeof value === "number" ? formatDecimal(value) : value;
  return state;
}

export function plantPayload({ roofs, ...facts }: PlantState) {
  return roofs.length === 1 ? { ...facts, ...roofs[0] } : { ...facts, roofs };
}

/** Power of all roofs in kWp; null while one of them is missing or no number. */
function totalPower(roofs: RoofState[]): number | null {
  const values = roofs.map((r) => (r.peakPower.trim() ? Number(r.peakPower.replace(",", ".")) : NaN));
  const total = values.reduce((sum, v) => sum + v, 0);
  return Number.isFinite(total) ? total : null;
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
  const { roofs } = value;
  const field = (key: FactKey, label: string, hint?: string) => (
    <Field id={key} label={label} hint={hint} error={errors[`plant.${key}`]}>
      <input
        id={key}
        type={key === "commissionedOn" ? "date" : "text"}
        // Phones show no minus sign on the decimal keyboard.
        inputMode={["commissionedOn", "latitude", "longitude"].includes(key) ? undefined : "decimal"}
        autoComplete="off"
        value={value[key]}
        aria-invalid={errors[`plant.${key}`] ? true : undefined}
        onChange={(e) => onChange({ ...value, [key]: e.target.value })}
      />
    </Field>
  );
  const roofField = (index: number, key: keyof Roof, label: string, hint?: string) => {
    const single = roofs.length === 1;
    const id = single ? key : `roof-${index}-${key}`;
    const error = errors[single ? `plant.${key}` : `plant.roofs.${index}.${key}`];
    return (
      <Field id={id} label={label} hint={hint} error={error}>
        <input
          id={id}
          type="text"
          inputMode={key === "azimuth" ? undefined : "decimal"}
          autoComplete="off"
          value={roofs[index]![key]}
          aria-invalid={error ? true : undefined}
          onChange={(e) =>
            onChange({
              ...value,
              roofs: roofs.map((r, i) => (i === index ? { ...r, [key]: e.target.value } : r)),
            })
          }
        />
      </Field>
    );
  };
  const angleFields = (index: number) => (
    <div className="form-row">
      {roofField(index, "tilt", "Neigung (Grad)", "0 = flach, 90 = senkrecht")}
      {roofField(index, "azimuth", "Ausrichtung (Grad)", "0 = Süden, -90 = Osten, 90 = Westen")}
    </div>
  );
  const total = totalPower(roofs);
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

  const [open, setOpen] = useState(props.open);
  // Shows the fields when the server refused one of their values.
  useEffect(() => {
    if (failed) setOpen(true);
  }, [failed, errors]);

  return (
    <details className="optional" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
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
          {roofs.length === 1 &&
            roofField(0, "peakPower", "Anlagenleistung (kWp)", "Für den Vergleich mit anderen Anlagen")}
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
        {roofs.length === 1
          ? angleFields(0)
          : roofs.map((_, i) => (
              <fieldset key={i}>
                <legend>Dachfläche {i + 1}</legend>
                <div className="form-row">
                  {roofField(i, "peakPower", "Leistung (kWp)")}
                  <div className="roof-remove">
                    <button
                      type="button"
                      className="btn"
                      aria-label={`Dachfläche ${i + 1} entfernen`}
                      onClick={() => onChange({ ...value, roofs: roofs.filter((_, k) => k !== i) })}
                    >
                      Entfernen
                    </button>
                  </div>
                </div>
                {angleFields(i)}
              </fieldset>
            ))}
        {errors["plant.roofs"] && <Notice kind="error">{errors["plant.roofs"]}</Notice>}
        {roofs.length > 1 && total !== null && (
          <p className="muted">Anlagenleistung zusammen: {formatDecimal(total)} kWp</p>
        )}
        {roofs.length < MAX_ROOFS && (
          <div>
            <button
              type="button"
              className="btn"
              onClick={() => onChange({ ...value, roofs: [...roofs, EMPTY_ROOF] })}
            >
              Weitere Dachfläche hinzufügen
            </button>
            {roofs.length === 1 && (
              <p className="muted">
                Für Module in verschiedene Richtungen, z. B. Ost und West. Jede Fläche bekommt eigene Werte.
              </p>
            )}
          </div>
        )}
        <div className="form-row">
          {weatherField("measurement", "Messung für das Wetter", "Leer für open_meteo")}
          {weatherField("system", "Kennung beim Wetter (system)", "Leer für den Namen der Anlage")}
        </div>
      </div>
    </details>
  );
}
