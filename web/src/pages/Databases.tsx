import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useCanWrite } from "../account.ts";
import { api, type Database, type DatabaseType } from "../api.ts";
import { Notice } from "../components/Field.tsx";
import { CheckIcon, PauseIcon, PlusIcon } from "../components/Icons.tsx";

export function Databases() {
  const canWrite = useCanWrite();
  const location = useLocation();
  const flash = (location.state as { flash?: string } | null)?.flash;
  const [data, setData] = useState<{ databases: Database[]; types: DatabaseType[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api<Database[]>("GET", "/api/databases"), api<DatabaseType[]>("GET", "/api/database-types")])
      .then(([databases, types]) => setData({ databases, types }))
      .catch((err: Error) => setError(err.message));
  }, []);

  if (error) return <Notice kind="error">Datenbanken konnten nicht geladen werden: {error}</Notice>;
  if (!data) return <p className="muted">Lädt …</p>;

  const live = data.databases.find((d) => d.enabled);
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Datenbanken</h1>
          <div className="sub">Jede aktive Datenbank erhält die Daten aller Anlagen.</div>
        </div>
        {canWrite && (
          <Link to="/databases/new" className="btn btn-primary">
            <PlusIcon /> Datenbank hinzufügen
          </Link>
        )}
      </div>
      {flash && <Notice kind="ok">{flash}</Notice>}
      {data.databases.length === 0 && (
        <div className="card">
          <p className="muted">
            Noch keine Datenbank eingerichtet. Ohne Datenbank werden keine Daten importiert.
          </p>
        </div>
      )}
      <div className="grid-cards">
        {data.databases.map((d) => {
          const type = data.types.find((t) => t.type === d.type);
          return (
            <article key={d.id} className="card inst-card" data-testid={`db-${d.name}`}>
              <div className="inst-head">
                <div>
                  {canWrite ? (
                    <Link to={`/databases/${d.id}/edit`}>{d.name}</Link>
                  ) : (
                    <strong>{d.name}</strong>
                  )}
                  <div className="inst-source">{type?.label ?? d.type}</div>
                </div>
                {d.enabled ? (
                  <span className="badge badge-ok">
                    <CheckIcon /> Aktiv
                  </span>
                ) : (
                  <span className="badge badge-neutral">
                    <PauseIcon /> Deaktiviert
                  </span>
                )}
              </div>
              <dl className="kv">
                {type?.fields.map((f) => (
                  <div key={f.key} style={{ display: "contents" }}>
                    <dt>{f.label}</dt>
                    <dd>
                      {f.kind === "secret"
                        ? d.secretsSet.includes(f.key)
                          ? "gespeichert"
                          : "nicht gesetzt"
                        : d.settings[f.key] || "–"}
                    </dd>
                  </div>
                ))}
              </dl>
              {d === live && (
                <div className="inst-foot">Live-Werte und Charts kommen aus dieser Datenbank.</div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
