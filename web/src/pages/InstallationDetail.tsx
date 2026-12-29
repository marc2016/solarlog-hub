import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useCanWrite } from "../account.ts";
import {
  api,
  ApiError,
  type Alerts,
  type Forecast,
  type ImportStatus,
  type Installation,
  type LiveValues,
} from "../api.ts";
import { AlertList } from "../components/AlertList.tsx";
import { Notice } from "../components/Field.tsx";
import { BackIcon, RefreshIcon } from "../components/Icons.tsx";
import { BackupSection } from "../components/BackupSection.tsx";
import { ComparisonSection } from "../components/ComparisonSection.tsx";
import { CoverageSection } from "../components/CoverageSection.tsx";
import { ExportSection } from "../components/ExportSection.tsx";
import { HistorySection } from "../components/HistorySection.tsx";
import { RevenueSection } from "../components/RevenueSection.tsx";
import { ForecastSection } from "../components/ForecastSection.tsx";
import { CurrentSection, InverterSection, PowerSection, YieldSection } from "../components/PlantValues.tsx";
import { PlantInfoSection } from "../components/PlantInfoSection.tsx";
import { ShareButton } from "../components/ShareButton.tsx";
import { StringSection } from "../components/StringSection.tsx";
import { StatusBadge } from "../components/StatusBadge.tsx";
import { formatDateTime, formatInterval, formatNumber, formatRelative } from "../format.ts";
import { usePolling } from "../hooks.ts";
import { sourceLabel } from "./Overview.tsx";

const PlantMap = lazy(() => import("../components/PlantMap.tsx"));

export function InstallationDetail() {
  const { id } = useParams() as { id: string };
  const base = `/api/installations/${id}`;
  const canWrite = useCanWrite();
  const location = useLocation();
  const flash = (location.state as { flash?: string } | null)?.flash;
  const [inst, setInst] = useState<Installation | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [importMsg, setImportMsg] = useState<{ kind: "warn" | "error"; text: string } | null>(null);
  const [dataVersion, setDataVersion] = useState(0);

  useEffect(() => {
    api<Installation>("GET", `/api/installations/${id}`)
      .then(setInst)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setNotFound(true);
      });
  }, [id]);

  const status = usePolling(() => api<ImportStatus>("GET", `/api/installations/${id}/status`), 30_000, [id]);
  const live = usePolling(() => api<LiveValues>("GET", `/api/installations/${id}/live`), 30_000, [
    id,
    dataVersion,
  ]);

  const alerts = usePolling(() => api<Alerts>("GET", "/api/alerts"), 60_000, [id]);

  const plant = inst?.plant;
  const position = plant?.latitude === undefined ? null : `${plant.latitude}|${plant.longitude}`;
  // The server accepts the angles only with location and power.
  const hasForecast = plant?.tilt !== undefined || plant?.roofs !== undefined;
  const forecast = usePolling(
    async () =>
      hasForecast
        ? (await api<{ forecast: Forecast | null }>("GET", `/api/installations/${id}/forecast`)).forecast
        : null,
    30 * 60_000,
    [id, hasForecast, position],
  );

  // While an import runs, poll the status quickly; when it ends, reload the data.
  const running = status.data?.running ?? false;
  const importing = running && !status.data?.refilling;
  const { refresh: refreshStatus, setData: setStatus } = status;
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => void refreshStatus(), 1500);
    return () => {
      window.clearInterval(t);
      setDataVersion((v) => v + 1);
    };
  }, [running, refreshStatus]);

  const importNow = async () => {
    setImportMsg(null);
    try {
      await api("POST", `/api/installations/${id}/import`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409)
        setImportMsg({ kind: "warn", text: "Für diese Anlage läuft bereits ein Import." });
      else setImportMsg({ kind: "error", text: (err as Error).message });
    }
    await refreshStatus();
  };

  if (notFound)
    return (
      <Notice kind="error">
        Diese Anlage gibt es nicht (mehr). Zurück zur <Link to="/">Übersicht</Link>.
      </Notice>
    );
  if (!inst) return <p className="muted">Lädt …</p>;

  const st = status.data;
  const lv = live.data;

  return (
    <div className="stack">
      <div>
        <Link to="/" className="back">
          <BackIcon /> Übersicht
        </Link>
        <div className="page-head">
          <div>
            <h1>{inst.name}</h1>
            <div className="sub">{sourceLabel(inst)}</div>
          </div>
          {canWrite && (
            <div className="actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void importNow()}
                disabled={running}
              >
                <RefreshIcon spinning={importing} /> {importing ? "Import läuft …" : "Jetzt importieren"}
              </button>
              <ShareButton installation={inst} />
              <Link to={`/installations/${id}/edit`} className="btn">
                Bearbeiten
              </Link>
            </div>
          )}
        </div>
      </div>
      {flash && <Notice kind="ok">{flash}</Notice>}
      {importMsg && <Notice kind={importMsg.kind}>{importMsg.text}</Notice>}

      <AlertList alerts={(alerts.data?.alerts ?? []).filter((a) => a.installationId === id)} linked={false} />

      <div className="grid-2">
        <CurrentSection live={lv} error={live.error} />

        <section className="card" aria-labelledby="status-title">
          <div className="chart-head">
            <h2 id="status-title">Import</h2>
            <StatusBadge status={st} />
          </div>
          {st && (
            <dl className="kv">
              <dt>Letzter Import</dt>
              <dd>
                {st.lastRun
                  ? `${formatDateTime(st.lastRun.finishedAt)} (${formatRelative(st.lastRun.finishedAt)})`
                  : "Noch keiner"}
              </dd>
              {st.lastRun?.result === "success" && (
                <>
                  <dt>Ergebnis</dt>
                  <dd>
                    {st.lastRun.filesRead} Dateien gelesen, {formatNumber(st.lastRun.pointsWritten)} Punkte
                    geschrieben
                  </dd>
                </>
              )}
              {st.lastRun?.result === "error" && (
                <>
                  <dt>Fehler</dt>
                  <dd className="err-text" role="alert">
                    {st.lastRun.error}
                  </dd>
                  <dt>Letzter Erfolg</dt>
                  <dd>{formatDateTime(st.lastSuccessAt)}</dd>
                </>
              )}
              {st.lastRun && st.lastRun.databases.length > 1 && (
                <>
                  <dt>Datenbanken</dt>
                  <dd>
                    <ul className="plain-list">
                      {st.lastRun.databases.map((d) => (
                        <li key={d.id} className={d.error ? "err-text" : undefined}>
                          {d.name}: {d.error ?? `${formatNumber(d.pointsWritten)} Punkte geschrieben`}
                        </li>
                      ))}
                    </ul>
                  </dd>
                </>
              )}
              <dt>Letzter Datensatz</dt>
              <dd>{formatDateTime(st.lastRun?.lastRecordAt)}</dd>
              <dt>Nächster Import</dt>
              <dd>
                {inst.enabled
                  ? `${formatDateTime(st.nextRunAt)} · alle ${formatInterval(inst.intervalSeconds)}`
                  : "Deaktiviert"}
              </dd>
            </dl>
          )}
        </section>
      </div>

      {(position || canWrite) && (
        <Suspense>
          <PlantMap
            key={id}
            installation={inst}
            onSaved={(saved) => {
              setInst(saved);
              setDataVersion((v) => v + 1);
            }}
          />
        </Suspense>
      )}
      <PlantInfoSection installation={inst} dataVersion={dataVersion} onSaved={setInst} />
      {inst.plant?.feedInTariff !== undefined && <RevenueSection id={id} dataVersion={dataVersion} />}
      {hasForecast && <ForecastSection forecast={forecast.data ?? null} error={forecast.error} />}
      <PowerSection
        base={base}
        dataVersion={dataVersion}
        position={position}
        forecast={forecast.data ?? null}
      />
      <StringSection key={`strings-${id}`} base={base} dataVersion={dataVersion} />
      <YieldSection base={base} dataVersion={dataVersion} />
      <HistorySection key={id} base={base} dataVersion={dataVersion} />
      {inst.plant?.peakPower !== undefined && <ComparisonSection id={id} dataVersion={dataVersion} />}
      <ExportSection key={`export-${id}`} base={base} dataVersion={dataVersion} />
      <CoverageSection id={id} dataVersion={dataVersion} status={st} onStarted={setStatus} />

      {canWrite && inst.source.type !== "http" && <BackupSection key={`backups-${id}`} base={base} />}

      {lv && <InverterSection live={lv} />}
    </div>
  );
}
