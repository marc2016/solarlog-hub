import { Fragment, useState, type ReactNode } from "react";
import { useCanWrite } from "../account.ts";
import { api, type Installation, type Plant, type PlantInfo } from "../api.ts";
import { formatDate, formatDecimal, formatNumber } from "../format.ts";
import { usePolling } from "../hooks.ts";
import { Notice } from "./Field.tsx";

const kWp = (kw: number) => `${formatDecimal(kw)} kWp`;

/** The facts that the hub calculates with and that nobody has entered yet. */
function missingFacts(
  plant: Plant | undefined,
  info: PlantInfo,
): Pick<Plant, "peakPower" | "commissionedOn"> {
  return {
    ...(plant?.peakPower === undefined && info.peakPower !== null && { peakPower: info.peakPower }),
    ...(plant?.commissionedOn === undefined &&
      info.commissionedOn !== null && { commissionedOn: info.commissionedOn }),
  };
}

function moduleCount(info: PlantInfo): ReactNode {
  if (info.moduleCount === null) return null;
  if (!info.moduleCountEstimated) return formatNumber(info.moduleCount);
  return (
    <>
      etwa {formatNumber(info.moduleCount)}{" "}
      <span className="muted">(geschätzt aus Anlagenleistung und Modultyp)</span>
    </>
  );
}

/** Modules, size and inverters as the Solar-Log describes them. */
export function PlantInfoSection(props: {
  installation: Installation;
  dataVersion: number;
  onSaved: (installation: Installation) => void;
}) {
  const { installation, dataVersion, onSaved } = props;
  const { id, plant } = installation;
  const canWrite = useCanWrite();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const { data, error } = usePolling(
    async () => (await api<{ info: PlantInfo | null }>("GET", `/api/installations/${id}/plant-info`)).info,
    30 * 60_000,
    [id, dataVersion],
  );

  if (error) return <Notice kind="error">Anlagendaten konnten nicht geladen werden: {error}</Notice>;
  if (!data) return null;

  const rows: [string, ReactNode][] = [
    [
      "Anlagenleistung",
      data.peakPower !== null &&
        kWp(data.peakPower) +
          (data.describedPower === null ? "" : ` (laut Beschreibung ${kWp(data.describedPower)})`),
    ],
    ["Module", data.modules],
    ["Anzahl der Module", moduleCount(data)],
    ["Leistung je Modul", data.moduleWatts !== null && `${formatNumber(data.moduleWatts)} W`],
    ["Wechselrichter", data.inverterText],
    ["Ausrichtung", data.orientation],
    ["Inbetriebnahme", data.commissionedOn ? formatDate(data.commissionedOn) : data.commissioning],
    ["Standort", data.site],
    ["Datenlogger", data.logger],
  ];
  const known = rows.filter(([, value]) => value);
  if (known.length === 0 && data.inverters.length === 0) return null;

  const missing = missingFacts(plant, data);
  const offers = [
    missing.peakPower !== undefined && `Leistung (${kWp(missing.peakPower)})`,
    missing.commissionedOn && `Inbetriebnahme (${formatDate(missing.commissionedOn)})`,
  ].filter(Boolean);
  const hasStrings = data.inverters.some((i) => i.strings.length > 0);

  const takeOver = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const body = { plant: { ...plant, ...missing } };
      onSaved(await api<Installation>("PUT", `/api/installations/${id}`, body));
    } catch (err) {
      setSaveError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card" aria-labelledby="plant-info-title">
      <h2 id="plant-info-title">Anlagendaten aus dem Solar-Log</h2>
      <dl className="kv">
        {known.map(([label, value]) => (
          <Fragment key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
      {canWrite && offers.length > 0 && (
        <div className="plant-info-offer">
          <p className="muted">
            Im Hub noch nicht eingetragen: {offers.join(" und ")}. Mit der Leistung vergleicht der Hub die
            Anlage mit den anderen.
          </p>
          <button type="button" className="btn" disabled={saving} onClick={() => void takeOver()}>
            {saving ? "Speichert …" : "Übernehmen"}
          </button>
        </div>
      )}
      {saveError && <Notice kind="error">{saveError}</Notice>}
      {data.inverters.length > 0 && (
        <details className="plant-info-inverters">
          <summary>
            {data.inverters.length === 1 ? "1 Wechselrichter" : `${data.inverters.length} Wechselrichter`} im
            Einzelnen
          </summary>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Wechselrichter</th>
                  <th>Typ</th>
                  <th className="num">Modulleistung</th>
                  {hasStrings && <th>Strings</th>}
                </tr>
              </thead>
              <tbody>
                {data.inverters.map((inverter, i) => (
                  <tr key={i}>
                    <td>{inverter.name}</td>
                    <td>{inverter.type ?? "–"}</td>
                    <td className="num">{inverter.power === null ? "–" : kWp(inverter.power / 1000)}</td>
                    {hasStrings && (
                      <td>
                        {inverter.strings
                          .map((s) => (s.power === null ? s.name : `${s.name} (${kWp(s.power / 1000)})`))
                          .join(", ") || "–"}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
