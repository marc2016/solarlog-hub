import { useEffect, useState, type FormEvent } from "react";
import { useCanWrite } from "../account.ts";
import {
  api,
  ApiError,
  type Alerts as AlertData,
  type FieldErrors,
  type Notifications,
  type SmtpSecurity,
  type TestResult,
} from "../api.ts";
import { AlertList } from "../components/AlertList.tsx";
import { Field, Notice } from "../components/Field.tsx";
import { PlugIcon } from "../components/Icons.tsx";
import { SecretInput, secretPayload, type SecretState } from "../components/SecretInput.tsx";
import { usePolling } from "../hooks.ts";

export function Alerts() {
  const canWrite = useCanWrite();
  const current = usePolling(() => api<AlertData>("GET", "/api/alerts"), 60_000);
  const [settings, setSettings] = useState<Notifications | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!canWrite) return;
    api<Notifications>("GET", "/api/notifications")
      .then(setSettings)
      .catch((err: Error) => setError(err.message));
  }, [canWrite]);

  const failed = current.data?.deliveryErrors;
  return (
    <div className="stack">
      <div>
        <h1>Warnungen</h1>
        <div className="sub muted">
          Der Hub prüft jede Stunde den Ertrag, die Wechselrichter, die Strings und ob neue Daten ankommen.
          Auf Wunsch schickt er am Monatsanfang einen Bericht.
        </div>
      </div>
      {current.error && <Notice kind="error">Warnungen konnten nicht geladen werden: {current.error}</Notice>}
      {current.data?.alerts.length === 0 && <Notice kind="ok">Zurzeit gibt es keine Warnungen.</Notice>}
      <AlertList alerts={current.data?.alerts ?? []} />
      {failed?.email && <Notice kind="error">Letzter Versand fehlgeschlagen. {failed.email}</Notice>}
      {failed?.pushover && <Notice kind="error">Letzter Versand fehlgeschlagen. {failed.pushover}</Notice>}
      {current.data?.reportError && (
        <Notice kind="error">Monatsbericht nicht verschickt. {current.data.reportError}</Notice>
      )}
      {error && <Notice kind="error">Einstellungen konnten nicht geladen werden: {error}</Notice>}
      {settings && (
        <NotificationForm
          key={version}
          settings={settings}
          saved={version > 0}
          onSaved={(s) => {
            setSettings(s);
            setVersion((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}

const PORTS: Record<SmtpSecurity, string> = { starttls: "587", tls: "465", none: "25" };
const secret = (isSet: boolean | undefined): SecretState =>
  isSet ? { mode: "keep" } : { mode: "set", value: "" };

function NotificationForm(props: {
  settings: Notifications;
  saved: boolean;
  onSaved: (settings: Notifications) => void;
}) {
  const { email: e, pushover: p } = props.settings;
  const [email, setEmail] = useState({
    enabled: e?.enabled ?? false,
    monthlyReport: e?.monthlyReport ?? false,
    host: e?.host ?? "",
    port: String(e?.port ?? PORTS.starttls),
    security: e?.security ?? ("starttls" as SmtpSecurity),
    username: e?.username ?? "",
    password: secret(e?.passwordSet),
    from: e?.from ?? "",
    to: e?.to.join(", ") ?? "",
  });
  const usesEmail = email.enabled || email.monthlyReport;
  const [pushover, setPushover] = useState({
    enabled: p?.enabled ?? false,
    token: secret(p?.tokenSet),
    userKey: secret(p?.userKeySet),
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saved, setSaved] = useState(props.saved);
  const [busy, setBusy] = useState(false);

  // Left-out secrets keep the stored value.
  const emailPayload = () => ({ ...email, password: secretPayload(email.password) });
  const pushoverPayload = () => ({
    enabled: pushover.enabled,
    token: secretPayload(pushover.token),
    userKey: secretPayload(pushover.userKey),
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    setErrors({});
    setSaved(false);
    try {
      props.onSaved(
        await api<Notifications>("PUT", "/api/notifications", {
          // A channel that was never set up stays that way.
          ...((e || usesEmail) && { email: emailPayload() }),
          ...((p || pushover.enabled) && { pushover: pushoverPayload() }),
        }),
      );
    } catch (err) {
      const fields = err instanceof ApiError ? err.fields : {};
      setErrors(fields);
      setMessage(
        Object.keys(fields).length > 0 ? "Bitte die markierten Felder prüfen." : (err as Error).message,
      );
      setBusy(false);
    }
  };

  const text = (key: "host" | "port" | "username" | "from" | "to", label: string, hint?: string) => {
    const error = errors[`email.${key}`];
    return (
      <Field id={key} label={label} hint={hint} error={error}>
        <input
          id={key}
          type={key === "port" ? "number" : "text"}
          inputMode={key === "from" || key === "to" ? "email" : undefined}
          autoComplete="off"
          value={email[key]}
          aria-invalid={error ? true : undefined}
          onChange={(ev) => setEmail((s) => ({ ...s, [key]: ev.target.value }))}
        />
      </Field>
    );
  };
  const pushoverSecret = (key: "token" | "userKey", label: string, isSet?: boolean, hint?: string) => {
    const error = errors[`pushover.${key}`];
    return (
      <Field id={key} label={label} hint={hint} error={error}>
        <SecretInput
          id={key}
          isSet={Boolean(isSet)}
          value={pushover[key]}
          onChange={(v) => setPushover((s) => ({ ...s, [key]: v }))}
          invalid={Boolean(error)}
        />
      </Field>
    );
  };

  return (
    <form className="card form" onSubmit={(event) => void submit(event)} noValidate>
      <h2>Empfänger</h2>
      {saved && <Notice kind="ok">Gespeichert.</Notice>}
      {message && <Notice kind="error">{message}</Notice>}
      <fieldset>
        <legend>E-Mail</legend>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={email.enabled}
            onChange={(ev) => setEmail((s) => ({ ...s, enabled: ev.target.checked }))}
          />
          Warnungen per E-Mail schicken
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={email.monthlyReport}
            onChange={(ev) => setEmail((s) => ({ ...s, monthlyReport: ev.target.checked }))}
          />
          Monatsbericht per E-Mail schicken
        </label>
        <p className="muted">
          Der Bericht kommt am 1. des Monats ab 8 Uhr und nennt für jede eigene Anlage Ertrag, Vergleich mit
          dem Vorjahr, Erlös und Störungen.
        </p>
        {usesEmail && (
          <>
            {text("to", "Empfänger", "Mehrere Adressen mit Komma trennen")}
            {text("from", "Absender", "Meist die Adresse des Postfachs, über das verschickt wird")}
            {text("host", "Mailserver (SMTP)", "z. B. smtp.example.org, steht in der Hilfe deines Anbieters")}
            <div className="form-row">
              <Field id="security" label="Verschlüsselung" error={errors["email.security"]}>
                <select
                  id="security"
                  value={email.security}
                  onChange={(ev) => {
                    const security = ev.target.value as SmtpSecurity;
                    setEmail((s) => ({
                      ...s,
                      security,
                      port: s.port === PORTS[s.security] ? PORTS[security] : s.port,
                    }));
                  }}
                >
                  <option value="starttls">STARTTLS</option>
                  <option value="tls">TLS</option>
                  <option value="none">Keine</option>
                </select>
              </Field>
              {text("port", "Port")}
            </div>
            <div className="form-row">
              {text("username", "Benutzer", "Leer, wenn der Server keine Anmeldung verlangt")}
              <Field
                id="password"
                label="Passwort"
                error={errors["email.password"]}
                hint="Manche Anbieter verlangen ein App-Passwort"
              >
                <SecretInput
                  id="password"
                  isSet={Boolean(e?.passwordSet)}
                  value={email.password}
                  onChange={(password) => setEmail((s) => ({ ...s, password }))}
                />
              </Field>
            </div>
            <TestButton
              label="Testnachricht senden"
              send={() => testChannel("email", emailPayload())}
              onErrors={setErrors}
            />
            {email.monthlyReport && (
              <TestButton
                label="Letzten Monatsbericht senden"
                send={() =>
                  api<TestResult>("POST", "/api/notifications/report", { settings: emailPayload() })
                }
                onErrors={setErrors}
              />
            )}
          </>
        )}
      </fieldset>
      <fieldset>
        <legend>Pushover</legend>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={pushover.enabled}
            onChange={(ev) => setPushover((s) => ({ ...s, enabled: ev.target.checked }))}
          />
          Warnungen über Pushover schicken
        </label>
        {pushover.enabled && (
          <>
            <p className="muted">
              Der Benutzerschlüssel steht nach der Anmeldung auf{" "}
              <a href="https://pushover.net/" target="_blank" rel="noreferrer">
                pushover.net
              </a>
              . Für das Token legst du dort eine eigene Anwendung an.
            </p>
            {pushoverSecret("userKey", "Benutzerschlüssel (User Key)", p?.userKeySet)}
            {pushoverSecret("token", "Token der Anwendung (API Token)", p?.tokenSet)}
            <TestButton
              label="Testnachricht senden"
              send={() => testChannel("pushover", pushoverPayload())}
              onErrors={setErrors}
            />
          </>
        )}
      </fieldset>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Speichert …" : "Speichern"}
        </button>
      </div>
    </form>
  );
}

const testChannel = (channel: "email" | "pushover", settings: object) =>
  api<TestResult>("POST", "/api/notifications/test", { channel, settings });

function TestButton(props: {
  label: string;
  send: () => Promise<TestResult>;
  onErrors: (errors: FieldErrors) => void;
}) {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const test = async () => {
    setTesting(true);
    setResult(null);
    props.onErrors({});
    try {
      setResult(await props.send());
    } catch (err) {
      if (err instanceof ApiError) props.onErrors(err.fields);
      setResult({ ok: false, error: (err as Error).message });
    } finally {
      setTesting(false);
    }
  };
  return (
    <div>
      <button type="button" className="btn" onClick={() => void test()} disabled={testing}>
        <PlugIcon /> {testing ? "Sendet …" : props.label}
      </button>
      {result && (
        <div className="test-result">
          <Notice kind={result.ok ? "ok" : "error"}>{result.ok ? result.message : result.error}</Notice>
        </div>
      )}
    </div>
  );
}
