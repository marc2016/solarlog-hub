import { api, type Totals } from "../api.ts";
import { formatEnergy, formatMoney, formatPower } from "../format.ts";
import { usePolling } from "../hooks.ts";

/** Sums of all own plants. They are loaded again when `dataVersion` changes. */
export function OverviewTotals({ dataVersion }: { dataVersion: string }) {
  const { data, error } = usePolling(() => api<Totals>("GET", "/api/totals"), 5 * 60_000, [dataVersion]);

  return (
    <section className="card" aria-labelledby="totals-title">
      <h2 id="totals-title">Alle Anlagen zusammen</h2>
      {data ? (
        <Sums totals={data} />
      ) : (
        <p className="muted">{error ? `Summen nicht verfügbar: ${error}` : "Lädt …"}</p>
      )}
      {data && error && <p className="muted totals-note">Aktualisierung fehlgeschlagen: {error}</p>}
    </section>
  );
}

function Sums({ totals }: { totals: Totals }) {
  const { energy, revenue, withoutToday, failed } = totals;
  const read = totals.installations - failed.length;
  const noneToday = withoutToday.length === read;
  const stat = (label: string, value: string, euros?: number) => (
    <div className="stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {euros !== undefined && <div className="meta">{formatMoney(euros)} Erlös</div>}
    </div>
  );

  const notes: string[] = [];
  if (noneToday) notes.push("Heute gibt es noch keine Werte.");
  else if (withoutToday.length > 0) notes.push(`Heute noch ohne Werte: ${withoutToday.join(", ")}.`);
  if (failed.length > 0)
    notes.push(`Nicht enthalten, weil die Abfrage fehlschlug: ${failed.map((f) => f.name).join(", ")}.`);
  if (revenue && revenue.installations < totals.installations)
    notes.push(
      `Erlös aus ${revenue.installations} von ${totals.installations} Anlagen, bei den anderen fehlt die ${
        failed.length > 0 ? "Vergütung oder die Abfrage schlug fehl" : "Vergütung"
      }.`,
    );
  if (revenue?.estimated)
    notes.push("Erlös geschätzt: Der Eigenverbrauch ist ein angenommener Anteil, keine Messung.");

  return (
    <>
      <div className="stats stats-4">
        {stat("Leistung", noneToday ? "–" : formatPower(totals.power))}
        {stat(
          "Ertrag heute",
          noneToday ? "–" : formatEnergy(energy.today),
          noneToday ? undefined : revenue?.today,
        )}
        {stat("Dieser Monat", formatEnergy(energy.month), revenue?.month)}
        {stat("Dieses Jahr", formatEnergy(energy.year), revenue?.year)}
      </div>
      {notes.map((note) => (
        <p key={note} className="muted totals-note">
          {note}
        </p>
      ))}
    </>
  );
}
