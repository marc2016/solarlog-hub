import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type Coverage, type Installation } from "../api.ts";
import { Notice } from "../components/Field.tsx";
import { BackIcon } from "../components/Icons.tsx";
import { formatDate, formatDateTime, formatDayOf, formatDayShare, formatNumber } from "../format.ts";

type Result = Coverage | { error: string };

/** The stored data of all installations. */
export function Data() {
  const [installations, setInstallations] = useState<Installation[] | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const list = await api<Installation[]>("GET", "/api/installations");
      if (cancelled) return;
      setInstallations(list);
      // One after the other: each query reads all stored years.
      for (const { id } of list) {
        const result = await api<Coverage>("GET", `/api/installations/${id}/coverage`).catch(
          (err: unknown): Result => ({ error: (err as Error).message }),
        );
        if (cancelled) return;
        setResults((r) => ({ ...r, [id]: result }));
      }
    };
    load().catch((err: unknown) => setError((err as Error).message));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="stack">
      <div>
        <Link to="/" className="back">
          <BackIcon /> Übersicht
        </Link>
        <h1>Datenbestand</h1>
      </div>
      {error ? (
        <Notice kind="error">{error}</Notice>
      ) : !installations ? (
        <p className="muted">Lädt …</p>
      ) : (
        <section className="card" aria-label="Datenbestand aller Anlagen">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Anlage</th>
                  <th>Keine Daten seit</th>
                  <th>Erster Datensatz</th>
                  <th className="num">Fehlende Tage</th>
                  <th className="num">Tage mit Daten</th>
                  <th>Minutenwerte ab</th>
                  <th>Letzter Datensatz</th>
                </tr>
              </thead>
              <tbody>
                {installations.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <Link to={`/installations/${i.id}`}>{i.name}</Link>
                    </td>
                    <Cells result={results[i.id]} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted coverage-note">
            Gezählt wird bis gestern. Die einzelnen Lücken stehen auf der Seite der Anlage.
          </p>
        </section>
      )}
    </div>
  );
}

/** Full days since the last record; 0 within 24 hours, so a night does not count. */
const daysWithoutData = (lastRecord: string | null) =>
  lastRecord ? Math.floor((Date.now() - Date.parse(lastRecord)) / 86_400_000) : 0;

function Cells({ result: r }: { result: Result | undefined }) {
  if (!r)
    return (
      <td colSpan={6} className="muted">
        Lädt …
      </td>
    );
  if ("error" in r)
    return (
      <td colSpan={6} className="err-text wrap">
        {r.error}
      </td>
    );
  if (r.since === null)
    return (
      <td colSpan={6} className="muted">
        Noch keine Daten
      </td>
    );
  const { days, missing } = r.total;
  const silent = daysWithoutData(r.lastRecord);
  return (
    <>
      <td className={silent > 0 ? "err-text" : undefined}>
        {silent > 0 ? (silent === 1 ? "1 Tag" : `${formatNumber(silent)} Tagen`) : "–"}
      </td>
      <td>{formatDate(r.since)}</td>
      <td className="num">{formatNumber(missing)}</td>
      <td className="num">{days > 0 ? formatDayShare(days, missing) : "–"}</td>
      <td>{r.firstRecord ? formatDayOf(r.firstRecord) : "–"}</td>
      <td>{formatDateTime(r.lastRecord)}</td>
    </>
  );
}
