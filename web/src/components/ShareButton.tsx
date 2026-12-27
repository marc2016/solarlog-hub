import { useRef, useState, type FormEvent } from "react";
import { api, ApiError, type FieldErrors, type Installation, type Share } from "../api.ts";
import { todayIso } from "../format.ts";
import { Field, Notice } from "./Field.tsx";
import { ShareList } from "./ShareList.tsx";

/** Days a link stays valid; the first day is today. */
const PERIODS = [
  { days: 1, label: "1 Tag" },
  { days: 7, label: "7 Tage" },
  { days: 30, label: "30 Tage" },
  { days: 365, label: "1 Jahr" },
];

function dayIn(days: number): string {
  const day = new Date(`${todayIso()}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** Dialog with the public links of an installation, or with those for all when it is null. */
export function ShareButton({ installation }: { installation: Pick<Installation, "id" | "name"> | null }) {
  const installationId = installation?.id ?? null;
  const dialog = useRef<HTMLDialogElement>(null);
  const [shares, setShares] = useState<Share[] | null>(null);
  const [name, setName] = useState("");
  /** Days, "date" or "never". */
  const [period, setPeriod] = useState("30");
  const [date, setDate] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = async () => {
    setError(null);
    setErrors({});
    setShares(null);
    dialog.current?.showModal();
    try {
      const all = await api<Share[]>("GET", "/api/shares");
      setShares(all.filter((s) => s.installationId === installationId));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrors({});
    const expiresOn = period === "never" ? null : period === "date" ? date : dayIn(Number(period));
    try {
      const share = await api<Share>("POST", "/api/shares", {
        installationId,
        name,
        expiresOn,
      });
      setShares([...(shares ?? []), share]);
      setName("");
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length > 0) setErrors(err.fields);
      else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className="btn" onClick={() => void open()}>
        Freigeben
      </button>
      <dialog ref={dialog} className="dialog dialog-wide" aria-labelledby="share-title">
        <h2 id="share-title">{installation ? `„${installation.name}“` : "Alle Anlagen"} freigeben</h2>
        <div className="dialog-body stack">
          <p>
            Wer einen Link hat, sieht ohne Anmeldung aktuelle Werte, Leistungskurven, Erträge und
            Wechselrichter{" "}
            {installation
              ? "dieser Anlage. Standort, Erlös, Zugangsdaten und andere Anlagen bleiben verborgen."
              : "aller eigenen Anlagen, auch später hinzugefügter. Standort, Erlös, Zugangsdaten und beobachtete Anlagen bleiben verborgen."}
          </p>
          {shares && shares.length > 0 && (
            <>
              <ShareList shares={shares} onRevoked={(id) => setShares(shares.filter((s) => s.id !== id))} />
              <p className="muted">
                Die Links funktionieren überall dort, wo der Hub unter {window.location.host} erreichbar ist.
              </p>
            </>
          )}
          {error && <Notice kind="error">{error}</Notice>}
          {shares && (
            <form className="share-form" onSubmit={(e) => void create(e)} noValidate>
              <Field id="share-name" label="Für wen (optional)" error={errors.name}>
                <input
                  id="share-name"
                  type="text"
                  value={name}
                  autoComplete="off"
                  aria-invalid={errors.name ? true : undefined}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field
                id="share-period"
                label="Gültig"
                error={period === "date" ? undefined : errors.expiresOn}
              >
                <select id="share-period" value={period} onChange={(e) => setPeriod(e.target.value)}>
                  {PERIODS.map(({ days, label }) => (
                    <option key={days} value={days}>
                      {label}
                    </option>
                  ))}
                  <option value="date">Bis zu einem Datum</option>
                  <option value="never">Unbegrenzt</option>
                </select>
              </Field>
              {period === "date" && (
                <Field id="share-date" label="Letzter Tag" error={errors.expiresOn}>
                  <input
                    id="share-date"
                    type="date"
                    value={date}
                    min={todayIso()}
                    aria-invalid={errors.expiresOn ? true : undefined}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </Field>
              )}
              <button type="submit" className="btn btn-primary" disabled={busy}>
                Link erstellen
              </button>
            </form>
          )}
        </div>
        <div className="actions" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>
            Schließen
          </button>
        </div>
      </dialog>
    </>
  );
}
