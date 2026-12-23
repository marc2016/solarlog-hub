import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  api,
  ApiError,
  type Database,
  type DatabaseType,
  type FieldErrors,
  type TestResult,
} from "../api.ts";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { Field, Notice } from "../components/Field.tsx";
import { BackIcon, PlugIcon } from "../components/Icons.tsx";
import { SecretInput, secretPayload, type SecretState } from "../components/SecretInput.tsx";

const EMPTY_SECRET: SecretState = { mode: "set", value: "" };

/** Form for one database, built from the fields its type describes. */
export function DatabaseForm() {
  const { id } = useParams();
  const editing = id !== undefined;
  const navigate = useNavigate();
  const [types, setTypes] = useState<DatabaseType[] | null>(null);
  const [original, setOriginal] = useState<Database | null>(null);
  const [typeId, setTypeId] = useState("");
  const [name, setName] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [values, setValues] = useState<Record<string, string>>({});
  const [secrets, setSecrets] = useState<Record<string, SecretState>>({});
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const load = async () => {
      const [t, d] = await Promise.all([
        api<DatabaseType[]>("GET", "/api/database-types"),
        id ? api<Database>("GET", `/api/databases/${id}`) : null,
      ]);
      setTypes(t);
      if (d) {
        setOriginal(d);
        setTypeId(d.type);
        setName(d.name);
        setEnabled(d.enabled);
        setValues(d.settings);
        setSecrets(Object.fromEntries(d.secretsSet.map((k) => [k, { mode: "keep" }])));
      } else {
        setTypeId(t[0]?.type ?? "");
        setName(t[0]?.label ?? "");
      }
    };
    load().catch((err: Error) => setLoadError(err.message));
  }, [id]);

  if (loadError) return <Notice kind="error">Datenbank konnte nicht geladen werden: {loadError}</Notice>;
  const type = types?.find((t) => t.type === typeId);
  if (!types || !type) return <p className="muted">Lädt …</p>;

  /** Left-out secrets keep the stored value. */
  const settings = () =>
    Object.fromEntries(
      type.fields.flatMap(({ key, kind }) => {
        const value = kind === "secret" ? secretPayload(secrets[key] ?? EMPTY_SECRET) : (values[key] ?? "");
        return value === undefined ? [] : [[key, value]];
      }),
    );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    setErrors({});
    const body = { type: typeId, name, enabled, settings: settings() };
    try {
      await (editing
        ? api<Database>("PUT", `/api/databases/${id}`, body)
        : api<Database>("POST", "/api/databases", body));
      navigate("/databases", {
        state: { flash: "Gespeichert. Die nächsten Importe schreiben mit diesen Einstellungen." },
      });
    } catch (err) {
      const fields = err instanceof ApiError ? err.fields : {};
      setErrors(fields);
      setMessage(
        Object.keys(fields).length > 0 ? "Bitte die markierten Felder prüfen." : (err as Error).message,
      );
      setBusy(false);
    }
  };

  const test = async () => {
    setTesting(true);
    setTestResult(null);
    setErrors({});
    try {
      setTestResult(
        await api<TestResult>("POST", "/api/databases/test", {
          ...(editing ? { databaseId: id } : {}),
          type: typeId,
          settings: settings(),
        }),
      );
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fields);
      setTestResult({ ok: false, error: (err as Error).message });
    } finally {
      setTesting(false);
    }
  };

  const remove = async () => {
    setConfirmDelete(false);
    try {
      await api("DELETE", `/api/databases/${id}`);
      navigate("/databases");
    } catch (err) {
      setMessage((err as Error).message);
    }
  };

  return (
    <div className="stack">
      <div>
        <Link to="/databases" className="back">
          <BackIcon /> Datenbanken
        </Link>
        <h1>{editing ? "Datenbank bearbeiten" : "Datenbank hinzufügen"}</h1>
      </div>

      <form className="card form" onSubmit={(e) => void submit(e)} noValidate>
        {message && <Notice kind="error">{message}</Notice>}
        <div className="form-row">
          <Field id="name" label="Name" error={errors.name}>
            <input
              id="name"
              type="text"
              value={name}
              maxLength={64}
              aria-invalid={errors.name ? true : undefined}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field id="type" label="Typ" error={errors.type}>
            <select id="type" value={typeId} disabled={editing} onChange={(e) => setTypeId(e.target.value)}>
              {types.map((t) => (
                <option key={t.type} value={t.type}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Daten in diese Datenbank schreiben
        </label>

        <fieldset>
          <legend>Verbindung</legend>
          {type.fields.map((f) => {
            const error = errors[`settings.${f.key}`];
            return (
              <Field key={f.key} id={f.key} label={f.label} error={error} hint={f.hint}>
                {f.kind === "secret" ? (
                  <SecretInput
                    id={f.key}
                    isSet={Boolean(original?.secretsSet.includes(f.key))}
                    value={secrets[f.key] ?? EMPTY_SECRET}
                    onChange={(s) => setSecrets((all) => ({ ...all, [f.key]: s }))}
                    invalid={Boolean(error)}
                  />
                ) : (
                  <input
                    id={f.key}
                    type={f.kind}
                    value={values[f.key] ?? ""}
                    aria-invalid={error ? true : undefined}
                    onChange={(e) => setValues((all) => ({ ...all, [f.key]: e.target.value }))}
                  />
                )}
              </Field>
            );
          })}
          <div>
            <button type="button" className="btn" onClick={() => void test()} disabled={testing}>
              <PlugIcon /> {testing ? "Teste …" : "Verbindung testen"}
            </button>
            {testResult && (
              <div className="test-result">
                <Notice kind={testResult.ok ? "ok" : "error"}>
                  {testResult.ok ? testResult.message : testResult.error}
                </Notice>
              </div>
            )}
          </div>
        </fieldset>

        <div className="form-actions">
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Speichert …" : "Speichern"}
            </button>
            <Link to="/databases" className="btn">
              Abbrechen
            </Link>
          </div>
          {editing && (
            <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)}>
              Datenbank entfernen
            </button>
          )}
        </div>
      </form>

      <ConfirmDialog
        open={confirmDelete}
        title={`„${original?.name ?? ""}“ entfernen?`}
        confirmLabel="Entfernen"
        danger
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
      >
        <p>Es wird nichts mehr in diese Datenbank geschrieben. Die gespeicherten Daten bleiben erhalten.</p>
      </ConfirmDialog>
    </div>
  );
}
