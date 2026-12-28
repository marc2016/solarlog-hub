import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError, type LiveValues, type PublicLinkInfo } from "../api.ts";
import { Notice } from "../components/Field.tsx";
import { HistorySection } from "../components/HistorySection.tsx";
import { BackIcon, Logo } from "../components/Icons.tsx";
import { CurrentSection, InverterSection, PowerSection, YieldSection } from "../components/PlantValues.tsx";
import { formatDateTime, formatEnergy, formatPower, formatRelative, setTimeZone } from "../format.ts";
import { usePolling } from "../hooks.ts";

const INVALID = "Dieser Link ist nicht gültig. Er ist abgelaufen oder wurde widerrufen.";

/** What a public link shows without a login: one plant, or all with a page for each. */
export function PublicLink() {
  const { token, plant: plantId } = useParams() as { token: string; plant?: string };
  const base = `/api/public/${encodeURIComponent(token)}`;
  const [link, setLink] = useState<PublicLinkInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<PublicLinkInfo>("GET", base)
      .then((l) => {
        setTimeZone(l.timezone);
        setLink(l);
      })
      .catch((err: unknown) =>
        setError(
          err instanceof ApiError && err.status === 404
            ? INVALID
            : "Die Seite ist gerade nicht verfügbar. Bitte versuche es später noch einmal.",
        ),
      );
  }, [base]);

  const plant = link?.plants?.find((p) => p.id === plantId);
  const title = !link ? null : link.plants ? (plant?.name ?? "Alle Anlagen") : link.name;
  useEffect(() => {
    if (title) document.title = `${title} – Solarlog Hub`;
  }, [title]);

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
        ) : !link ? (
          <p className="muted">Lädt …</p>
        ) : !link.plants ? (
          <Values base={base} name={link.name} />
        ) : plantId === undefined ? (
          <AllPlants base={base} token={token} plants={link.plants} />
        ) : (
          <>
            <Link to={`/share/${token}`} className="back">
              <BackIcon /> Alle Anlagen
            </Link>
            {plant ? (
              <Values key={plant.id} base={`${base}/plants/${plant.id}`} name={plant.name} />
            ) : (
              <Notice kind="error">Diese Anlage gibt es nicht (mehr).</Notice>
            )}
          </>
        )}
      </main>
    </>
  );
}

type PlantLive = LiveValues | { error: string };

function AllPlants(props: { base: string; token: string; plants: { id: string; name: string }[] }) {
  const { base, token, plants } = props;
  const { data } = usePolling(
    async () => {
      const load = async ({ id }: { id: string }): Promise<[string, PlantLive]> => {
        try {
          return [id, await api<LiveValues>("GET", `${base}/plants/${id}/live`)];
        } catch (err) {
          return [id, { error: (err as Error).message }];
        }
      };
      return new Map(await Promise.all(plants.map(load)));
    },
    60_000,
    [base],
  );
  const current = [...(data?.values() ?? [])].flatMap((l) => ("error" in l || l.dataTime === null ? [] : l));
  const sum = (value: (l: LiveValues) => number) => current.reduce((s, l) => s + value(l), 0);

  return (
    <div className="stack">
      <h1>Alle Anlagen</h1>
      {plants.length === 0 && <p className="muted">Es gibt noch keine Anlagen.</p>}
      {current.length > 0 && (
        <section className="card" aria-labelledby="total-title">
          <h2 id="total-title">Zusammen</h2>
          <div className="stats">
            <div className="stat hero">
              <div className="label">Leistung</div>
              <div className="value">{formatPower(sum((l) => l.totalPac))}</div>
            </div>
            <div className="stat hero">
              <div className="label">Ertrag heute</div>
              <div className="value">{formatEnergy(sum((l) => l.totalEday))}</div>
            </div>
            {current.length < plants.length && (
              <div className="stat meta" style={{ gridColumn: "1 / -1" }}>
                {current.length} von {plants.length} Anlagen haben aktuelle Daten.
              </div>
            )}
          </div>
        </section>
      )}
      <div className="grid-cards">
        {plants.map(({ id, name }) => (
          <article key={id} className="card inst-card" aria-label={name}>
            <div className="inst-head">
              <Link to={`/share/${token}/${id}`}>{name}</Link>
            </div>
            <PlantSummary live={data?.get(id)} />
          </article>
        ))}
      </div>
    </div>
  );
}

function PlantSummary({ live }: { live: PlantLive | undefined }) {
  if (live && !("error" in live) && live.dataTime !== null)
    return (
      <div className="stats">
        <div className="stat">
          <div className="label">Leistung</div>
          <div className="value">{formatPower(live.totalPac)}</div>
        </div>
        <div className="stat">
          <div className="label">Ertrag heute</div>
          <div className="value">{formatEnergy(live.totalEday)}</div>
        </div>
        <div className="stat meta" style={{ gridColumn: "1 / -1" }}>
          Stand {formatDateTime(live.dataTime)} ({formatRelative(live.dataTime)})
        </div>
      </div>
    );
  return (
    <p className="muted" style={{ margin: 0 }}>
      {!live
        ? "Lädt …"
        : "error" in live
          ? live.error
          : live.lastRecordAt
            ? `Letzte Daten vom ${formatDateTime(live.lastRecordAt)}`
            : "Noch keine Daten gespeichert."}
    </p>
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
