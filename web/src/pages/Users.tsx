import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAccount } from "../account.ts";
import { api, type Share, type User } from "../api.ts";
import { Notice } from "../components/Field.tsx";
import { PlusIcon } from "../components/Icons.tsx";
import { ShareList } from "../components/ShareList.tsx";
import { ROLE_LABELS } from "../format.ts";

export function Users() {
  const location = useLocation();
  const flash = (location.state as { flash?: string } | null)?.flash;
  const account = useAccount();
  const [users, setUsers] = useState<User[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<User[]>("GET", "/api/users")
      .then(setUsers)
      .catch((err: Error) => setError(err.message));
  }, []);

  if (error) return <Notice kind="error">Benutzer konnten nicht geladen werden: {error}</Notice>;
  if (!users) return <p className="muted">Lädt …</p>;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Benutzer</h1>
          <div className="sub">Wer lesen darf, sieht alles außer dieser Seite, ändert aber nichts.</div>
        </div>
        <Link to="/users/new" className="btn btn-primary">
          <PlusIcon /> Benutzer hinzufügen
        </Link>
      </div>
      {flash && <Notice kind="ok">{flash}</Notice>}
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Rechte</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td className="wrap">
                  {u.builtIn ? u.name : <Link to={`/users/${u.id}/edit`}>{u.name}</Link>}
                  {u.name === account.name && <span className="muted"> (du)</span>}
                  {u.builtIn && (
                    <div className="muted">
                      Passwort aus <code>ADMIN_PASSWORD</code>
                    </div>
                  )}
                </td>
                <td>{ROLE_LABELS[u.role]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PublicLinks />
    </div>
  );
}

/** The links of all installations: they give access too. */
function PublicLinks() {
  const [shares, setShares] = useState<Share[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Share[]>("GET", "/api/shares")
      .then(setShares)
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <section className="card" aria-labelledby="links-title">
      <h2 id="links-title">Öffentliche Links</h2>
      {error ? (
        <Notice kind="error">{error}</Notice>
      ) : !shares ? (
        <p className="muted">Lädt …</p>
      ) : shares.length === 0 ? (
        <p className="muted">
          Es gibt keine. Mit „Freigeben“ erstellst du sie, für eine Anlage auf ihrer Seite und für alle in der
          Übersicht.
        </p>
      ) : (
        <ShareList
          shares={shares}
          showInstallation
          onRevoked={(id) => setShares(shares.filter((s) => s.id !== id))}
        />
      )}
    </section>
  );
}
