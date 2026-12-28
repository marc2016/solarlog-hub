import { Link } from "react-router-dom";
import { useCanWrite } from "../account.ts";
import { api, type Database, type ImportStatus, type Installation, type LiveValues } from "../api.ts";
import { Notice } from "../components/Field.tsx";
import { AlertIcon, PlusIcon } from "../components/Icons.tsx";
import { OverviewCharts } from "../components/OverviewCharts.tsx";
import { OverviewTotals } from "../components/OverviewTotals.tsx";
import { ShareButton } from "../components/ShareButton.tsx";
import { StatusBadge } from "../components/StatusBadge.tsx";
import {
  formatDateTime,
  formatEnergy,
  formatInterval,
  formatNumber,
  formatPower,
  formatRelative,
  isoDayOf,
  todayIso,
} from "../format.ts";
import { usePolling } from "../hooks.ts";

interface OverviewData {
  installations: Installation[];
  status: Record<string, ImportStatus>;
  databases: Database[];
  live: Record<string, LiveValues | { error: string }>;
}

async function loadOverview(): Promise<OverviewData> {
  const [installations, status, databases] = await Promise.all([
    api<Installation[]>("GET", "/api/installations"),
    api<Record<string, ImportStatus>>("GET", "/api/status"),
    api<Database[]>("GET", "/api/databases"),
  ]);
  const live: OverviewData["live"] = {};
  if (databases.some((d) => d.enabled)) {
    await Promise.all(
      installations.map(async (inst) => {
        try {
          live[inst.id] = await api<LiveValues>("GET", `/api/installations/${inst.id}/live`);
        } catch (err) {
          live[inst.id] = { error: (err as Error).message };
        }
      }),
    );
  }
  return { installations, status, databases, live };
}

export function sourceLabel(inst: Installation): string {
  const s = inst.source;
  if (s.type === "http") return `Web: ${s.url}`;
  if (s.type === "local") return `Lokal: ${s.directory}`;
  return `FTP: ${s.username ? `${s.username}@` : ""}${s.host}${s.port !== 21 ? `:${s.port}` : ""}${s.directory}`;
}

export function Overview() {
  const canWrite = useCanWrite();
  const { data, error, loading } = usePolling(loadOverview, 30_000);

  if (loading && !data) return <p className="muted">Lädt …</p>;
  if (!data) return <Notice kind="error">Übersicht konnte nicht geladen werden: {error}</Notice>;

  const databaseOk = data.databases.some((d) => d.enabled);
  const own = data.installations.filter((i) => !i.observed);
  const observed = data.installations.filter((i) => i.observed);
  // Changes when an import stored new values, and at midnight.
  const dataVersion = [
    todayIso(),
    ...own.map(({ id }) => {
      const live = data.live[id];
      return `${id} ${live && !("error" in live) ? live.lastRecordAt : ""}`;
    }),
  ].join();
  const cards = (installations: Installation[]) => (
    <div className="grid-cards">
      {installations.map((inst) => (
        <InstallationCard
          key={inst.id}
          inst={inst}
          status={data.status[inst.id]}
          live={data.live[inst.id]}
          databaseOk={databaseOk}
        />
      ))}
    </div>
  );
  const firstRun = !databaseOk || data.installations.length === 0;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Übersicht</h1>
          <div className="sub">
            {data.installations.length === 1 ? "1 Anlage" : `${data.installations.length} Anlagen`} ·
            aktualisiert sich alle 30 Sekunden
          </div>
        </div>
        <div className="actions">
          {!firstRun && (
            <Link to="/data" className="btn">
              Datenbestand
            </Link>
          )}
          {canWrite && own.length > 0 && <ShareButton installation={null} />}
          {canWrite && (
            <Link to="/installations/new" className="btn btn-primary">
              <PlusIcon /> Anlage hinzufügen
            </Link>
          )}
        </div>
      </div>
      {error && <Notice kind="warn">Aktualisierung fehlgeschlagen: {error}</Notice>}

      {firstRun && !canWrite && (
        <Notice kind="info">
          Der Hub ist noch nicht fertig eingerichtet. Das kann nur ein Benutzer mit Schreibrechten.
        </Notice>
      )}
      {firstRun && canWrite && (
        <section className="card" aria-labelledby="setup-title">
          <h2 id="setup-title">Einrichtung</h2>
          <ol className="steps">
            <li className={databaseOk ? "done" : undefined}>
              <div>
                <Link to={data.databases.length > 0 ? "/databases" : "/databases/new"}>
                  Datenbank einrichten
                </Link>
                <div className="muted">Hier werden die Daten aller Anlagen gespeichert.</div>
              </div>
            </li>
            <li className={data.installations.length > 0 ? "done" : undefined}>
              <div>
                <Link to="/installations/new">Anlage hinzufügen</Link>
                <div className="muted">Zugang zum Solar-Log eintragen und die Verbindung testen.</div>
              </div>
            </li>
          </ol>
        </section>
      )}

      {databaseOk && own.length > 1 && <OverviewTotals dataVersion={dataVersion} />}
      {own.length > 0 && cards(own)}
      {observed.length > 0 && (
        <section className="stack" aria-labelledby="observed-title">
          <h2 id="observed-title">Beobachtete Anlagen</h2>
          {cards(observed)}
        </section>
      )}
    </div>
  );
}

function InstallationCard(props: {
  inst: Installation;
  status: ImportStatus | undefined;
  live: LiveValues | { error: string } | undefined;
  databaseOk: boolean;
}) {
  const { inst, status, live } = props;
  const failed = status?.lastRun?.result === "error";
  const liveValues = live && !("error" in live) ? live : undefined;
  const hasData = liveValues?.dataTime != null;
  const today = todayIso();
  const lastDay = liveValues?.lastRecordAt ? isoDayOf(liveValues.lastRecordAt) : undefined;
  // Values from last night still count on the first day of a month.
  const showCharts = hasData || lastDay?.slice(0, 7) === today.slice(0, 7);

  return (
    <article className={`card inst-card${failed ? " failed" : ""}`} data-testid={`inst-${inst.name}`}>
      <div className="inst-head">
        <div>
          <Link to={`/installations/${inst.id}`}>{inst.name}</Link>
          <div className="inst-source">{sourceLabel(inst)}</div>
        </div>
        <StatusBadge status={status} />
      </div>

      {hasData ? (
        <div className="stats">
          <div className="stat">
            <div className="label">Leistung</div>
            <div className="value">{formatPower(liveValues.totalPac)}</div>
          </div>
          <div className="stat">
            <div className="label">Ertrag heute</div>
            <div className="value">{formatEnergy(liveValues.totalEday)}</div>
          </div>
          <div className="stat meta" style={{ gridColumn: "1 / -1" }}>
            Stand {formatDateTime(liveValues.dataTime)} ({formatRelative(liveValues.dataTime)})
          </div>
        </div>
      ) : (
        <p className="muted" style={{ margin: 0 }}>
          {!props.databaseOk
            ? "Es ist noch keine Datenbank eingerichtet."
            : live && "error" in live
              ? `Live-Werte nicht verfügbar: ${live.error}`
              : liveValues?.lastRecordAt
                ? `Letzte Daten vom ${formatDateTime(liveValues.lastRecordAt)} (${formatRelative(liveValues.lastRecordAt)})`
                : liveValues
                  ? "Noch keine Daten gespeichert."
                  : "Lädt …"}
        </p>
      )}

      {liveValues && lastDay && showCharts && (
        <OverviewCharts id={inst.id} live={liveValues} today={today} liveDay={lastDay} />
      )}

      <div className="inst-foot">
        {status?.lastRun ? (
          <div>
            Letzter Import {formatDateTime(status.lastRun.finishedAt)}
            {status.lastRun.result === "success" && ` · ${formatNumber(status.lastRun.pointsWritten)} Punkte`}
          </div>
        ) : (
          <div>Noch kein Import</div>
        )}
        {failed && (
          <div className="err" role="alert">
            <AlertIcon /> {status.lastRun!.error}
          </div>
        )}
        <div>
          {inst.enabled
            ? `Nächster Import ${status?.nextRunAt ? formatRelative(status.nextRunAt) : "–"} · alle ${formatInterval(inst.intervalSeconds)}`
            : "Deaktiviert – keine automatischen Importe"}
        </div>
      </div>
    </article>
  );
}
