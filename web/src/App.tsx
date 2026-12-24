import { useCallback, useEffect, useState, type ReactNode } from "react";
import { NavLink, Route, Routes, useNavigate } from "react-router-dom";
import { AccountProvider } from "./account.ts";
import { api, setUnauthorizedHandler, type Account, type Session } from "./api.ts";
import { AlertBell } from "./components/AlertBell.tsx";
import { Notice } from "./components/Field.tsx";
import { Logo } from "./components/Icons.tsx";
import { QuickSearch } from "./components/QuickSearch.tsx";
import { ROLE_LABELS, setTimeZone } from "./format.ts";
import { Alerts } from "./pages/Alerts.tsx";
import { DatabaseForm } from "./pages/DatabaseForm.tsx";
import { Data } from "./pages/Data.tsx";
import { Databases } from "./pages/Databases.tsx";
import { InstallationDetail } from "./pages/InstallationDetail.tsx";
import { InstallationForm } from "./pages/InstallationForm.tsx";
import { Login } from "./pages/Login.tsx";
import { Overview } from "./pages/Overview.tsx";
import { UserForm } from "./pages/UserForm.tsx";
import { Users } from "./pages/Users.tsx";

type State = "loading" | "login" | "nopassword" | "ok";

export function App() {
  const [state, setState] = useState<State>("loading");
  const [account, setAccount] = useState<Account | null>(null);
  const navigate = useNavigate();

  const checkSession = useCallback(async () => {
    try {
      const s = await api<Session>("GET", "/api/session");
      setTimeZone(s.timezone);
      setAccount(s.user);
      setState("ok");
    } catch (err) {
      setState((err as { status?: number }).status === 503 ? "nopassword" : "login");
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler((status) => setState(status === 503 ? "nopassword" : "login"));
    void checkSession();
  }, [checkSession]);

  const logout = async () => {
    try {
      await api("POST", "/api/logout");
    } finally {
      setState("login");
      navigate("/");
    }
  };

  if (state === "loading") return <div className="login-wrap muted">Lädt …</div>;
  if (state === "nopassword")
    return (
      <div className="login-wrap">
        <div className="card login">
          <div className="brand">
            <Logo /> Solarlog Hub
          </div>
          <p>
            Die Oberfläche ist gesperrt, weil kein Admin-Passwort gesetzt ist. Setze die Umgebungsvariable{" "}
            <code>ADMIN_PASSWORD</code> und starte den Container neu.
          </p>
        </div>
      </div>
    );
  if (state === "login" || !account) return <Login onLoggedIn={() => void checkSession()} />;

  const canWrite = account.role === "write";
  const writer = (page: ReactNode) =>
    canWrite ? page : <Notice kind="warn">Dafür brauchst du Schreibrechte.</Notice>;

  return (
    <AccountProvider value={account}>
      <header className="topbar">
        <div className="topbar-inner">
          <NavLink to="/" className="brand">
            <Logo /> <span className="brand-text">Solarlog Hub</span>
          </NavLink>
          <nav className="nav" aria-label="Hauptnavigation">
            <NavLink to="/" end>
              Übersicht
            </NavLink>
            <NavLink to="/databases">Datenbanken</NavLink>
            <NavLink to="/alerts">Warnungen</NavLink>
            {canWrite && <NavLink to="/users">Benutzer</NavLink>}
          </nav>
          <div className="topbar-actions">
            <QuickSearch />
            <AlertBell />
            <span
              className="account"
              title={`Angemeldet als ${account.name}, Rechte: ${ROLE_LABELS[account.role]}`}
            >
              {account.name}
            </span>
            <button type="button" className="btn btn-ghost" onClick={() => void logout()}>
              Abmelden
            </button>
          </div>
        </div>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/alerts" element={<Alerts />} />
          <Route path="/data" element={<Data />} />
          <Route path="/databases" element={<Databases />} />
          <Route path="/databases/new" element={writer(<DatabaseForm />)} />
          <Route path="/databases/:id/edit" element={writer(<DatabaseForm />)} />
          <Route path="/installations/new" element={writer(<InstallationForm />)} />
          <Route path="/installations/:id" element={<InstallationDetail />} />
          <Route path="/installations/:id/edit" element={writer(<InstallationForm />)} />
          <Route path="/users" element={writer(<Users />)} />
          <Route path="/users/new" element={writer(<UserForm onOwnChange={checkSession} />)} />
          <Route path="/users/:id/edit" element={writer(<UserForm onOwnChange={checkSession} />)} />
          <Route
            path="*"
            element={
              <div className="card">
                <h1>Seite nicht gefunden</h1>
                <p className="muted">
                  Zurück zur <NavLink to="/">Übersicht</NavLink>.
                </p>
              </div>
            }
          />
        </Routes>
      </main>
    </AccountProvider>
  );
}
