import { useCallback, useEffect, useState } from "react";
import { NavLink, Route, Routes, useNavigate } from "react-router-dom";
import { api, setUnauthorizedHandler } from "./api.ts";
import { AlertBell } from "./components/AlertBell.tsx";
import { Logo } from "./components/Icons.tsx";
import { QuickSearch } from "./components/QuickSearch.tsx";
import { setTimeZone } from "./format.ts";
import { Alerts } from "./pages/Alerts.tsx";
import { DatabaseForm } from "./pages/DatabaseForm.tsx";
import { Data } from "./pages/Data.tsx";
import { Databases } from "./pages/Databases.tsx";
import { InstallationDetail } from "./pages/InstallationDetail.tsx";
import { InstallationForm } from "./pages/InstallationForm.tsx";
import { Login } from "./pages/Login.tsx";
import { Overview } from "./pages/Overview.tsx";

type State = "loading" | "login" | "nopassword" | "ok";

export function App() {
  const [state, setState] = useState<State>("loading");
  const navigate = useNavigate();

  const checkSession = useCallback(async () => {
    try {
      const s = await api<{ authenticated: boolean; timezone: string }>("GET", "/api/session");
      setTimeZone(s.timezone);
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
  if (state === "login") return <Login onLoggedIn={() => void checkSession()} />;

  return (
    <>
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
          </nav>
          <div className="topbar-actions">
            <QuickSearch />
            <AlertBell />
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
          <Route path="/databases/new" element={<DatabaseForm />} />
          <Route path="/databases/:id/edit" element={<DatabaseForm />} />
          <Route path="/installations/new" element={<InstallationForm />} />
          <Route path="/installations/:id" element={<InstallationDetail />} />
          <Route path="/installations/:id/edit" element={<InstallationForm />} />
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
    </>
  );
}
