import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, type FieldErrors, type Installation, type TestResult } from "../api.ts";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { Field, Notice } from "../components/Field.tsx";
import { BackIcon, PlugIcon } from "../components/Icons.tsx";
import {
  EMPTY_PLANT,
  PlantFields,
  plantPayload,
  plantState,
  type PlantState,
  type WeatherState,
} from "../components/PlantFields.tsx";
import { SecretInput, secretPayload, type SecretState } from "../components/SecretInput.tsx";

interface FormState {
  name: string;
  enabled: boolean;
  intervalSeconds: string;
  observed: boolean;
  type: "ftp" | "http" | "local";
  url: string;
  host: string;
  port: string;
  username: string;
  password: SecretState;
  directory: string;
  plant: PlantState;
  weather: WeatherState;
  /** null = not chosen: on for own plants, off for observed ones */
  alertsEnabled: boolean | null;
  threshold: string;
}

const EMPTY: FormState = {
  name: "",
  enabled: true,
  intervalSeconds: "600",
  observed: false,
  type: "ftp",
  url: "",
  host: "",
  port: "21",
  username: "",
  password: { mode: "set", value: "" },
  directory: "/",
  plant: EMPTY_PLANT,
  weather: { measurement: "", system: "" },
  alertsEnabled: null,
  threshold: "",
};

function fromInstallation(i: Installation): FormState {
  const s = i.source;
  return {
    name: i.name,
    enabled: i.enabled,
    intervalSeconds: String(i.intervalSeconds),
    observed: i.observed ?? false,
    type: s.type,
    url: s.type === "http" ? s.url : "",
    host: s.type === "ftp" ? s.host : "",
    port: s.type === "ftp" ? String(s.port) : "21",
    username: s.type === "ftp" ? s.username : "",
    password: s.type === "ftp" && s.passwordSet ? { mode: "keep" } : { mode: "set", value: "" },
    directory: s.type === "http" ? "/" : s.directory,
    plant: plantState(i.plant),
    weather: { measurement: i.weather?.measurement ?? "", system: i.weather?.system ?? "" },
    alertsEnabled: i.alerts?.enabled ?? null,
    threshold: String(i.alerts?.threshold ?? ""),
  };
}

const withoutRoofErrors = (errors: FieldErrors): FieldErrors =>
  Object.fromEntries(
    Object.entries(errors).filter(([key]) => !/^plant\.(roofs|peakPower|tilt|azimuth)/.test(key)),
  );

function sourcePayload(f: FormState) {
  if (f.type === "http") return { type: "http", url: f.url };
  if (f.type === "local") return { type: "local", directory: f.directory };
  const password = secretPayload(f.password);
  return {
    type: "ftp",
    host: f.host,
    port: f.port,
    username: f.username,
    directory: f.directory,
    ...(password === undefined ? {} : { password }),
  };
}

export function InstallationForm() {
  const { id } = useParams();
  const editing = id !== undefined;
  const navigate = useNavigate();
  const [original, setOriginal] = useState<Installation | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<{ kind: "ok" | "error" | "warn"; text: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [confirm, setConfirm] = useState<"rename" | "delete" | null>(null);

  useEffect(() => {
    if (!id) return;
    api<Installation>("GET", `/api/installations/${id}`)
      .then((inst) => {
        setOriginal(inst);
        setForm(fromInstallation(inst));
      })
      .catch((err: Error) => setLoadError(err.message));
  }, [id]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const passwordSet = original?.source.type === "ftp" && original.source.passwordSet;

  const save = async () => {
    setBusy(true);
    setMessage(null);
    setErrors({});
    const body = {
      name: form.name,
      enabled: form.enabled,
      intervalSeconds: form.intervalSeconds,
      observed: form.observed,
      source: sourcePayload(form),
      plant: plantPayload(form.plant),
      weather: form.weather,
      alerts: { enabled: form.alertsEnabled, threshold: form.threshold },
    };
    try {
      const saved = editing
        ? await api<Installation>("PUT", `/api/installations/${id}`, body)
        : await api<Installation>("POST", "/api/installations", body);
      navigate(`/installations/${saved.id}`, {
        state: { flash: editing ? "Änderungen gespeichert." : "Anlage angelegt. Der erste Import läuft." },
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        setMessage({
          kind: "error",
          text: Object.keys(err.fields).length > 0 ? "Bitte die markierten Felder prüfen." : err.message,
        });
      } else setMessage({ kind: "error", text: String(err) });
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (editing && original && form.name.trim() !== original.name) setConfirm("rename");
    else void save();
  };

  const remove = async () => {
    setConfirm(null);
    try {
      await api("DELETE", `/api/installations/${id}`);
      navigate("/");
    } catch (err) {
      setMessage({ kind: "error", text: (err as Error).message });
    }
  };

  const test = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await api<TestResult>("POST", "/api/installations/test", {
        ...(editing ? { installationId: id } : {}),
        source: sourcePayload(form),
      });
      setTestResult(result);
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length > 0) setErrors(err.fields);
      setTestResult({ ok: false, error: (err as Error).message });
    } finally {
      setTesting(false);
    }
  };

  if (loadError) return <Notice kind="error">Anlage konnte nicht geladen werden: {loadError}</Notice>;
  if (editing && !original) return <p className="muted">Lädt …</p>;

  const alertsEnabled = form.alertsEnabled ?? !form.observed;
  const err = (key: string) => errors[key];
  const inv = (key: string) => (errors[key] ? true : undefined);

  return (
    <div className="stack">
      <div>
        <Link to={editing ? `/installations/${id}` : "/"} className="back">
          <BackIcon /> {editing ? original!.name : "Übersicht"}
        </Link>
        <h1>{editing ? "Anlage bearbeiten" : "Anlage hinzufügen"}</h1>
      </div>

      <form className="card form" onSubmit={submit} noValidate>
        {message && <Notice kind={message.kind}>{message.text}</Notice>}
        {errors._ && <Notice kind="error">{errors._}</Notice>}

        <Field
          id="name"
          label="Name"
          error={err("name")}
          hint={
            <>
              Unter diesem Namen (<code>system</code>) werden die Daten gespeichert.
            </>
          }
        >
          <input
            id="name"
            type="text"
            value={form.name}
            maxLength={64}
            aria-invalid={inv("name")}
            onChange={(e) => set("name", e.target.value)}
            required
          />
        </Field>

        <div className="form-row">
          <Field
            id="interval"
            label="Abfrageintervall (Sekunden)"
            error={err("intervalSeconds")}
            hint="60 bis 86400, Standard 600 (10 Minuten)"
          >
            <input
              id="interval"
              type="number"
              min={60}
              max={86400}
              step={60}
              value={form.intervalSeconds}
              aria-invalid={inv("intervalSeconds")}
              onChange={(e) => set("intervalSeconds", e.target.value)}
            />
          </Field>
          <Field id="type" label="Quelle" error={err("source.type")}>
            <select
              id="type"
              value={form.type}
              onChange={(e) => set("type", e.target.value as FormState["type"])}
            >
              <option value="ftp">FTP-Server des Solar-Log</option>
              <option value="http">Webseite des Solar-Log</option>
              <option value="local">Lokales Verzeichnis</option>
            </select>
          </Field>
        </div>

        <label className="checkbox">
          <input type="checkbox" checked={form.enabled} onChange={(e) => set("enabled", e.target.checked)} />
          Automatisch importieren
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={form.observed}
            onChange={(e) => set("observed", e.target.checked)}
          />
          Fremde Anlage, nur zur Beobachtung
        </label>

        <fieldset>
          <legend>{{ ftp: "FTP-Zugang", http: "Webseite", local: "Verzeichnis" }[form.type]}</legend>
          {form.type === "ftp" && (
            <>
              <div className="form-row">
                <Field id="host" label="Host" error={err("source.host")} hint="z. B. 192.168.1.10">
                  <input
                    id="host"
                    type="text"
                    value={form.host}
                    aria-invalid={inv("source.host")}
                    onChange={(e) => set("host", e.target.value)}
                  />
                </Field>
                <Field id="port" label="Port" error={err("source.port")}>
                  <input
                    id="port"
                    type="number"
                    min={1}
                    max={65535}
                    value={form.port}
                    aria-invalid={inv("source.port")}
                    onChange={(e) => set("port", e.target.value)}
                  />
                </Field>
              </div>
              <div className="form-row">
                <Field id="username" label="Benutzer" error={err("source.username")} hint="Leer für anonym">
                  <input
                    id="username"
                    type="text"
                    autoComplete="off"
                    value={form.username}
                    onChange={(e) => set("username", e.target.value)}
                  />
                </Field>
                <Field id="password" label="Passwort" error={err("source.password")}>
                  <SecretInput
                    id="password"
                    isSet={Boolean(passwordSet)}
                    value={form.password}
                    onChange={(v) => set("password", v)}
                    invalid={Boolean(err("source.password"))}
                  />
                </Field>
              </div>
            </>
          )}
          {form.type === "http" ? (
            <Field
              id="url"
              label="Adresse"
              error={err("source.url")}
              hint="Adresse der Seite, auf der die Anlage zu sehen ist. Sie muss die Dateien des Solar-Log enthalten, z. B. base_vars.js. Frag bei fremden Anlagen den Betreiber."
            >
              <input
                id="url"
                type="url"
                placeholder="http://"
                value={form.url}
                aria-invalid={inv("source.url")}
                onChange={(e) => set("url", e.target.value)}
              />
            </Field>
          ) : (
            <Field
              id="directory"
              label={form.type === "ftp" ? "Verzeichnis auf dem FTP-Server" : "Pfad im Container"}
              error={err("source.directory")}
              hint={form.type === "ftp" ? "Ordner mit base_vars.js, meist /" : "z. B. /solarlog"}
            >
              <input
                id="directory"
                type="text"
                value={form.directory}
                aria-invalid={inv("source.directory")}
                onChange={(e) => set("directory", e.target.value)}
              />
            </Field>
          )}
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

        <PlantFields
          value={form.plant}
          weather={form.weather}
          errors={errors}
          open={original?.plant !== undefined}
          onChange={(v) => {
            // The messages name roofs by position.
            if (v.roofs.length !== form.plant.roofs.length) setErrors(withoutRoofErrors);
            set("plant", v);
          }}
          onWeatherChange={(v) => set("weather", v)}
        />

        <fieldset>
          <legend>Warnungen</legend>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={alertsEnabled}
              onChange={(e) => set("alertsEnabled", e.target.checked)}
            />
            Bei starken Abweichungen warnen
          </label>
          {alertsEnabled && (
            <Field
              id="threshold"
              label="Schwelle für den Ertrag (%)"
              error={err("alerts.threshold")}
              hint="Warnt, wenn der Ertrag drei Tage lang darunter liegt, verglichen mit dem erwarteten Ertrag und den anderen Anlagen. Braucht Leistung und Standort bzw. zwei weitere Anlagen mit Leistung. Gilt auch für jeden String im Vergleich zu den anderen Strings."
            >
              <input
                id="threshold"
                type="number"
                min={10}
                max={95}
                placeholder="60"
                value={form.threshold}
                aria-invalid={inv("alerts.threshold")}
                onChange={(e) => set("threshold", e.target.value)}
              />
            </Field>
          )}
          <p className="muted">
            Empfänger richtest du unter <Link to="/alerts">Warnungen</Link> ein.
          </p>
        </fieldset>

        <div className="form-actions">
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Speichert …" : editing ? "Speichern" : "Anlage anlegen"}
            </button>
            <Link to={editing ? `/installations/${id}` : "/"} className="btn">
              Abbrechen
            </Link>
          </div>
          {editing && (
            <button type="button" className="btn btn-danger" onClick={() => setConfirm("delete")}>
              Anlage löschen
            </button>
          )}
        </div>
      </form>

      <ConfirmDialog
        open={confirm === "rename"}
        title="Anlage umbenennen?"
        confirmLabel="Umbenennen und speichern"
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          void save();
        }}
      >
        <p>
          Neue Daten werden unter <code>system="{form.name.trim()}"</code> geschrieben. Bisherige Daten
          bleiben unter <code>system="{original?.name}"</code> und erscheinen nicht mehr in den Charts dieser
          Anlage.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "delete"}
        title={`„${original?.name ?? ""}“ löschen?`}
        confirmLabel="Löschen"
        danger
        onCancel={() => setConfirm(null)}
        onConfirm={() => void remove()}
      >
        <p>
          Die Anlage wird nicht mehr abgefragt. Ihre bereits importierten Daten bleiben in den Datenbanken
          erhalten.
        </p>
      </ConfirmDialog>
    </div>
  );
}
