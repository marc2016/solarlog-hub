import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAccount } from "../account.ts";
import { api, ApiError, type FieldErrors, type Role, type User } from "../api.ts";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { Field, Notice } from "../components/Field.tsx";
import { BackIcon } from "../components/Icons.tsx";
import { ROLE_LABELS } from "../format.ts";

export function UserForm({ onOwnChange }: { onOwnChange: () => Promise<void> }) {
  const { id } = useParams();
  const editing = id !== undefined;
  const navigate = useNavigate();
  const account = useAccount();
  const [original, setOriginal] = useState<User | null>(null);
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("read");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!id) return;
    api<User[]>("GET", "/api/users")
      .then((users) => {
        const user = users.find((u) => u.id === id && !u.builtIn);
        if (!user) throw new Error("Diesen Benutzer gibt es nicht (mehr).");
        setOriginal(user);
        setName(user.name);
        setRole(user.role);
      })
      .catch((err: Error) => setLoadError(err.message));
  }, [id]);

  if (loadError) return <Notice kind="error">Benutzer konnte nicht geladen werden: {loadError}</Notice>;
  if (editing && !original) return <p className="muted">Lädt …</p>;
  const own = original !== null && original.name === account.name;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    setErrors({});
    try {
      if (editing) {
        // An empty password field keeps the current one.
        await api<User>("PUT", `/api/users/${id}`, { name, role, ...(password && { password }) });
        if (own) await onOwnChange();
      } else await api<User>("POST", "/api/users", { name, role, password });
      navigate("/users", { state: { flash: `„${name.trim()}“ ist gespeichert.` } });
    } catch (err) {
      const fields = err instanceof ApiError ? err.fields : {};
      setErrors(fields);
      setMessage(
        Object.keys(fields).length > 0 ? "Bitte die markierten Felder prüfen." : (err as Error).message,
      );
      setBusy(false);
    }
  };

  const remove = async () => {
    setConfirmDelete(false);
    try {
      await api("DELETE", `/api/users/${id}`);
      navigate("/users", { state: { flash: `„${original?.name}“ ist gelöscht.` } });
    } catch (err) {
      setMessage((err as Error).message);
    }
  };

  return (
    <div className="stack">
      <div>
        <Link to="/users" className="back">
          <BackIcon /> Benutzer
        </Link>
        <h1>{editing ? "Benutzer bearbeiten" : "Benutzer hinzufügen"}</h1>
      </div>

      <form className="card form" onSubmit={(e) => void submit(e)} noValidate>
        {message && <Notice kind="error">{message}</Notice>}
        <Field id="name" label="Benutzername" error={errors.name}>
          <input
            id="name"
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            value={name}
            maxLength={64}
            aria-invalid={errors.name ? true : undefined}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field
          id="password"
          label={editing ? "Neues Passwort" : "Passwort"}
          error={errors.password}
          hint={
            editing
              ? "Leer lassen, um das bisherige zu behalten. Ein neues meldet den Benutzer überall ab."
              : "Mindestens 8 Zeichen"
          }
        >
          <input
            id="password"
            type="password"
            autoComplete="new-password"
            value={password}
            aria-invalid={errors.password ? true : undefined}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Field
          id="role"
          label="Rechte"
          error={errors.role}
          hint={
            own
              ? "Deine eigenen Rechte kann nur ein anderer Benutzer ändern."
              : role === "read"
                ? "Sieht alle Anlagen, Datenbanken und Warnungen, ändert aber nichts."
                : "Darf alles ändern, auch Benutzer."
          }
        >
          <select id="role" value={role} disabled={own} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="read">{ROLE_LABELS.read}</option>
            <option value="write">{ROLE_LABELS.write}</option>
          </select>
        </Field>
        <div className="form-actions">
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Speichert …" : "Speichern"}
            </button>
            <Link to="/users" className="btn">
              Abbrechen
            </Link>
          </div>
          {editing && !own && (
            <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)}>
              Benutzer löschen
            </button>
          )}
        </div>
      </form>

      <ConfirmDialog
        open={confirmDelete}
        title={`„${original?.name ?? ""}“ löschen?`}
        confirmLabel="Löschen"
        danger
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
      >
        <p>Der Benutzer wird sofort abgemeldet und kann sich nicht mehr anmelden.</p>
      </ConfirmDialog>
    </div>
  );
}
