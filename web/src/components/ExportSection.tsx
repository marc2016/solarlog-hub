import { useState } from "react";
import { api, download, type YieldHistory } from "../api.ts";
import { usePolling } from "../hooks.ts";
import { Field, Notice } from "./Field.tsx";
import { DownloadIcon } from "./Icons.tsx";

/** Downloads the stored yields as a CSV file. */
export function ExportSection({ base, dataVersion }: { base: string; dataVersion: number }) {
  const [period, setPeriod] = useState("month");
  /** "" is all years. */
  const [year, setYear] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const { data, error, loading } = usePolling(
    () => api<YieldHistory>("GET", `${base}/history`),
    10 * 60_000,
    [base, dataVersion],
  );
  const years = (data?.years ?? []).map((y) => y.period).reverse();

  const save = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await download(`${base}/export?${new URLSearchParams({ period, ...(year && { year }) }).toString()}`);
    } catch (err) {
      setFailed((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="export-title">
      <h2 id="export-title">Erträge exportieren</h2>
      {error ? (
        <Notice kind="error">{error}</Notice>
      ) : years.length === 0 ? (
        <div className="chart-empty">{loading && !data ? "Lädt …" : "Noch keine Daten"}</div>
      ) : (
        <div className="export-form">
          <div className="form-row">
            <Field id="export-period" label="Werte">
              <select id="export-period" value={period} onChange={(e) => setPeriod(e.target.value)}>
                <option value="day">Tageswerte</option>
                <option value="month">Monatswerte</option>
                <option value="year">Jahreswerte</option>
              </select>
            </Field>
            <Field id="export-year" label="Zeitraum">
              <select id="export-year" value={year} onChange={(e) => setYear(e.target.value)}>
                <option value="">Alle Jahre</option>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <button type="button" className="btn" onClick={() => void save()} disabled={busy}>
            <DownloadIcon /> CSV herunterladen
          </button>
          {failed && <Notice kind="error">{failed}</Notice>}
          <p className="muted">
            Ertrag in kWh, mit eingetragener Vergütung auch der Erlös nach dem heutigen Satz. Fehlende Tage
            bleiben leer.
          </p>
        </div>
      )}
    </section>
  );
}
