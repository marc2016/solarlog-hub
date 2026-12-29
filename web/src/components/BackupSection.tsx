import { useEffect, useState } from "react";
import { api, download, type Backup } from "../api.ts";
import { formatBytes, formatDate, formatNumber } from "../format.ts";
import { Notice } from "./Field.tsx";
import { DownloadIcon } from "./Icons.tsx";

const SHOWN = 5;

/** Backups the Solar-Log uploaded next to its data. */
export function BackupSection({ base }: { base: string }) {
  const [backups, setBackups] = useState<Backup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  // Loaded once, not polled: every request opens a connection to the FTP server.
  useEffect(() => {
    api<Backup[]>("GET", `${base}/backups`)
      .then(setBackups)
      .catch((err: Error) => setError(err.message));
  }, [base]);

  const save = async (name: string) => {
    setBusy(name);
    setFailed(null);
    try {
      await download(`${base}/backups/${encodeURIComponent(name)}`);
    } catch (err) {
      setFailed((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const table = (rows: Backup[]) => (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {/* First, so that it is in reach on a phone, where the table scrolls. */}
            <th>
              <span className="sr-only">Herunterladen</span>
            </th>
            <th>Datum</th>
            <th>Inhalt</th>
            <th>Datei</th>
            <th className="num">Größe</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.name}>
              <td>
                <button
                  type="button"
                  className="btn"
                  aria-label={`${b.name} herunterladen`}
                  title="Herunterladen"
                  onClick={() => void save(b.name)}
                  disabled={busy !== null}
                >
                  <DownloadIcon />
                </button>
              </td>
              <td>{b.date ? formatDate(b.date) : "–"}</td>
              <td>{b.kind === "data" ? "Daten" : "Konfiguration"}</td>
              <td>{b.name}</td>
              <td className="num">{formatBytes(b.size)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <section className="card" aria-labelledby="backups-title">
      <h2 id="backups-title">Sicherungen des Solar-Log</h2>
      {error ? (
        <Notice kind="error">{error}</Notice>
      ) : !backups ? (
        <p className="muted">Lädt …</p>
      ) : backups.length === 0 ? (
        <p className="muted">Im Verzeichnis dieser Anlage liegen keine Sicherungen.</p>
      ) : (
        <>
          {failed && <Notice kind="error">{failed}</Notice>}
          {table(backups.slice(0, SHOWN))}
          {backups.length > SHOWN && (
            <details>
              <summary>{formatNumber(backups.length - SHOWN)} weitere anzeigen</summary>
              {table(backups.slice(SHOWN))}
            </details>
          )}
          <p className="muted coverage-note">
            Sicherungen der Konfiguration können Zugangsdaten enthalten. Gib sie nicht weiter.
          </p>
        </>
      )}
    </section>
  );
}
