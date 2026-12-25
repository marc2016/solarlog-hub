import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useCanWrite } from "../account.ts";
import { api, type Installation, type Place } from "../api.ts";
import { formatDecimal } from "../format.ts";
import { imageryOf } from "../imagery.ts";
import { Notice } from "./Field.tsx";

interface Point {
  latitude: number;
  longitude: number;
  /** Undefined until it is known. */
  region?: string | null;
}

const GERMANY: L.LatLngBoundsLiteral = [
  [47.2, 5.8],
  [55.1, 15.1],
];
/** A house fills a good part of the map. */
const ROOF_ZOOM = 19;
/** Further out the surveying offices deliver no images. */
const IMAGERY_MIN_ZOOM = 14;
const MAX_ZOOM = 21;

const PIN = L.divIcon({
  className: "map-pin",
  html: '<svg width="28" height="36" viewBox="0 0 28 36" aria-hidden="true"><path d="M14 1C6.8 1 1 6.8 1 14c0 9.3 13 21 13 21s13-11.7 13-21C27 6.8 21.2 1 14 1Z"/><circle cx="14" cy="14" r="5"/></svg>',
  iconSize: [28, 36],
  iconAnchor: [14, 35],
});

/** The plant from above. Users with write access set its location here. */
export default function PlantMap(props: { installation: Installation; onSaved: (i: Installation) => void }) {
  const { installation, onSaved } = props;
  const canWrite = useCanWrite();
  const latitude = installation.plant?.latitude;
  const longitude = installation.plant?.longitude;
  const stored = useMemo<Point | null>(
    () => (latitude === undefined || longitude === undefined ? null : { latitude, longitude }),
    [latitude, longitude],
  );

  const [changing, setChanging] = useState(false);
  const [draft, setDraft] = useState<Point | null>(null);
  const [region, setRegion] = useState<{ of: Point; code: string | null } | null>(null);
  const [view, setView] = useState<"image" | "map">("image");
  const [imageError, setImageError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editing = canWrite && (changing || !stored);
  const point = (editing ? draft : null) ?? stored;
  const known = point?.region !== undefined ? point.region : region?.of === point ? region?.code : undefined;
  const imagery = known === undefined ? null : imageryOf(known);

  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);

  useEffect(() => {
    const m = L.map(container.current!, { scrollWheelZoom: false, maxZoom: MAX_ZOOM, zoomControl: false });
    L.control.zoom({ zoomInTitle: "Vergrößern", zoomOutTitle: "Verkleinern" }).addTo(m);
    m.attributionControl.setPrefix(
      '<a href="https://leafletjs.com" target="_blank" rel="noreferrer">Leaflet</a>',
    );
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxNativeZoom: 19,
      maxZoom: MAX_ZOOM,
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>-Mitwirkende',
    }).addTo(m);
    m.fitBounds(GERMANY);
    // The page keeps scrolling over the map until the user works with it.
    m.on("focus", () => m.scrollWheelZoom.enable());
    m.on("blur", () => m.scrollWheelZoom.disable());
    setMap(m);
    return () => {
      m.remove();
      setMap(null);
    };
  }, []);

  useEffect(() => {
    if (!map || !point) return;
    const position: L.LatLngTuple = [point.latitude, point.longitude];
    const marker = L.marker(position, { icon: PIN, interactive: false, keyboard: false }).addTo(map);
    return () => void marker.remove();
  }, [map, point]);

  useEffect(() => {
    if (!map || !stored) return;
    map.setView([stored.latitude, stored.longitude], ROOF_ZOOM);
  }, [map, stored]);

  useEffect(() => {
    if (!map || !editing) return;
    const onClick = ({ latlng }: L.LeafletMouseEvent) => {
      const { lat, lng } = latlng.wrap();
      // Six decimals are about ten centimetres.
      setDraft({ latitude: Number(lat.toFixed(6)), longitude: Number(lng.toFixed(6)) });
    };
    map.on("click", onClick);
    return () => void map.off("click", onClick);
  }, [map, editing]);

  useEffect(() => {
    if (!point || point.region !== undefined) return;
    let current = true;
    setImageError(null);
    const query = `latitude=${point.latitude}&longitude=${point.longitude}`;
    api<{ region: string | null }>("GET", `/api/places/region?${query}`)
      .then(({ region: code }) => current && setRegion({ of: point, code }))
      .catch((err: Error) => current && setImageError(err.message));
    return () => {
      current = false;
    };
  }, [point]);

  useEffect(() => {
    if (!map || !imagery || view !== "image") return;
    let loaded = false;
    setImageError(null);
    const layer = L.tileLayer.wms(imagery.url, {
      layers: imagery.layer,
      styles: "",
      format: "image/jpeg",
      version: "1.3.0",
      minZoom: IMAGERY_MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      attribution: imagery.attribution,
    });
    layer.on("tileload", () => {
      loaded = true;
      setImageError(null);
    });
    layer.on("tileerror", () => {
      if (!loaded) setImageError(`${new URL(imagery.url).host} liefert gerade keine Bilder`);
    });
    layer.addTo(map);
    return () => void layer.remove();
  }, [map, imagery, view]);

  const stop = () => {
    setChanging(false);
    setDraft(null);
    setError(null);
    if (map && stored) map.setView([stored.latitude, stored.longitude], ROOF_ZOOM);
  };

  const pick = (place: Place) => {
    setDraft(place);
    map?.setView([place.latitude, place.longitude], ROOF_ZOOM);
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      const body = { latitude: draft.latitude, longitude: draft.longitude };
      onSaved(await api<Installation>("PUT", `/api/installations/${installation.id}/location`, body));
      setChanging(false);
      setDraft(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="map-title">
      <div className="chart-head">
        <h2 id="map-title">Standort</h2>
        <div className="actions">
          <div className="segmented" role="group" aria-label="Kartenansicht">
            <button type="button" aria-pressed={view === "image"} onClick={() => setView("image")}>
              Luftbild
            </button>
            <button type="button" aria-pressed={view === "map"} onClick={() => setView("map")}>
              Karte
            </button>
          </div>
          {canWrite && !editing && (
            <button type="button" className="btn" onClick={() => setChanging(true)}>
              Standort ändern
            </button>
          )}
        </div>
      </div>
      {editing && <PlaceSearch onPick={pick} />}
      {/* Leaflet adds its own classes to the container, so React must never change them. */}
      <div className={editing ? "map-editing" : undefined}>
        <div ref={container} className="map" role="group" aria-label="Karte" />
      </div>
      {editing && (
        <div className="map-actions">
          <span className="muted" role="status">
            {draft
              ? `Gewählt: ${formatDecimal(draft.latitude)}° N, ${formatDecimal(draft.longitude)}° O`
              : "Adresse suchen oder auf das Dach in der Karte klicken."}
          </span>
          <div className="actions">
            {(stored || draft) && (
              <button type="button" className="btn" onClick={stop} disabled={busy}>
                Abbrechen
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void save()}
              disabled={!draft || busy}
            >
              Standort übernehmen
            </button>
          </div>
        </div>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {view === "image" &&
        point &&
        (imageError ? (
          <p className="map-note">Luftbild nicht verfügbar: {imageError}</p>
        ) : (
          known !== undefined &&
          !imagery && <p className="map-note">Für diesen Ort gibt es kein freies Luftbild.</p>
        ))}
    </section>
  );
}

function PlaceSearch({ onPick }: { onPick: (place: Place) => void }) {
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const search = async (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    setError(null);
    setPlaces(null);
    try {
      const { places: hits } = await api<{ places: Place[] }>(
        "GET",
        `/api/places?q=${encodeURIComponent(query.trim())}`,
      );
      setPlaces(hits);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="map-search">
      <form role="search" onSubmit={(e) => void search(e)}>
        <input
          type="text"
          aria-label="Adresse oder Ort"
          placeholder="Straße, Hausnummer, Ort"
          autoComplete="off"
          enterKeyHint="search"
          maxLength={200}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit" className="btn" disabled={busy}>
          {busy ? "Sucht …" : "Suchen"}
        </button>
      </form>
      {error && <Notice kind="error">Suche nicht möglich: {error}</Notice>}
      {places?.length === 0 && <p className="map-note">Nichts gefunden.</p>}
      {places && places.length > 0 && (
        <ul className="plain-list map-hits" aria-label="Treffer">
          {places.map((place) => (
            <li key={`${place.latitude}|${place.longitude}`}>
              <button
                type="button"
                onClick={() => {
                  onPick(place);
                  setPlaces(null);
                }}
              >
                {place.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
