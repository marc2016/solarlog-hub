import { useState, type FormEvent } from "react";
import { api, ApiError } from "../api.ts";
import { Field, Notice } from "../components/Field.tsx";
import { Logo } from "../components/Icons.tsx";

export function Login({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("POST", "/api/login", { username, password });
      onLoggedIn();
    } catch (err) {
      if (err instanceof ApiError && err.status === 429)
        setError("Zu viele Fehlversuche. Bitte warte 15 Minuten und versuche es dann erneut.");
      else
        setError(
          err instanceof ApiError && err.status === 401
            ? "Benutzername oder Passwort falsch"
            : String((err as Error).message),
        );
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <form className="card login" onSubmit={(e) => void submit(e)}>
        <div className="brand">
          <Logo size={30} /> Solarlog Hub
        </div>
        {error && <Notice kind="error">{error}</Notice>}
        <Field
          id="username"
          label="Benutzername"
          hint={
            <>
              Mit dem <code>ADMIN_PASSWORD</code> heißt der Benutzer „admin“.
            </>
          }
        >
          <input
            id="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoFocus
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
        </Field>
        <Field id="password" label="Passwort">
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </Field>
        <button type="submit" className="btn btn-primary" disabled={busy || !username.trim() || !password}>
          {busy ? "Anmelden …" : "Anmelden"}
        </button>
      </form>
    </div>
  );
}
