import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api, ApiError, type LiveValues, type PublicPlantInfo } from "../api.ts";
import { Notice } from "../components/Field.tsx";
import { HistorySection } from "../components/HistorySection.tsx";
import { Logo } from "../components/Icons.tsx";
import { CurrentSection, InverterSection, PowerSection, YieldSection } from "../components/PlantValues.tsx";
import { setTimeZone } from "../format.ts";
import { usePolling } from "../hooks.ts";

/** What a public link shows, without a login. */
export function PublicPlant() {
  const { token } = useParams() as { token: string };
  const base = `/api/public/${encodeURIComponent(token)}`;
  const [plant, setPlant] = useState<PublicPlantInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<PublicPlantInfo>("GET", base)
      .then((p) => {
        setTimeZone(p.timezone);
        document.title = `${p.name} – Solarlog Hub`;
        setPlant(p);
      })
      .catch((err: unknown) =>
        setError(
          err instanceof ApiError && err.status === 404
            ? "Dieser Link ist nicht gültig. Er ist abgelaufen oder wurde widerrufen."
            : "Die Seite ist gerade nicht verfügbar. Bitte versuche es später noch einmal.",
        ),
      );
  }, [base]);

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <span className="brand">
            <Logo /> Solarlog Hub
          </span>
        </div>
      </header>
      <main>
        {error ? (
          <Notice kind="error">{error}</Notice>
        ) : !plant ? (
          <p className="muted">Lädt …</p>
        ) : (
          <Values base={base} name={plant.name} />
        )}
      </main>
    </>
  );
}

function Values({ base, name }: { base: string; name: string }) {
  const live = usePolling(() => api<LiveValues>("GET", `${base}/live`), 60_000, [base]);
  // Load the charts again when an import stored new values.
  const [dataVersion, setDataVersion] = useState(0);
  const dataTime = live.data?.dataTime;
  const [shownTime, setShownTime] = useState(dataTime);
  if (dataTime !== shownTime) {
    setShownTime(dataTime);
    if (shownTime !== undefined) setDataVersion((v) => v + 1);
  }

  return (
    <div className="stack">
      <h1>{name}</h1>
      <CurrentSection live={live.data} error={live.error} />
      <PowerSection base={base} dataVersion={dataVersion} position={null} forecast={null} />
      <YieldSection base={base} dataVersion={dataVersion} />
      <HistorySection base={base} dataVersion={dataVersion} />
      {live.data && <InverterSection live={live.data} />}
    </div>
  );
}
