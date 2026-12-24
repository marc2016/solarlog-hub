import { useRef } from "react";
import { useLocation } from "react-router-dom";
import { api, type Alerts } from "../api.ts";
import { usePolling } from "../hooks.ts";
import { AlertList } from "./AlertList.tsx";
import { Notice } from "./Field.tsx";
import { BellIcon } from "./Icons.tsx";

/** The bell in the header: number of active warnings, and their list on click. */
export function AlertBell() {
  const { pathname } = useLocation();
  const { data, error, refresh } = usePolling(() => api<Alerts>("GET", "/api/alerts"), 60_000, [pathname]);
  const panel = useRef<HTMLDivElement>(null);
  const alerts = data?.alerts ?? [];

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost bell"
        popoverTarget="alert-panel"
        aria-label={alerts.length > 0 ? `Aktuelle Warnungen: ${alerts.length}` : "Aktuelle Warnungen"}
      >
        <BellIcon />
        {alerts.length > 0 && <span className="bell-count">{alerts.length}</span>}
      </button>
      <div
        ref={panel}
        id="alert-panel"
        className="topbar-panel"
        popover="auto"
        onToggle={(e) => {
          if (e.newState === "open") void refresh();
        }}
        onClick={(e) => {
          if ((e.target as Element).closest("a")) panel.current?.hidePopover();
        }}
      >
        <div className="stack">
          {error && <Notice kind="error">Warnungen konnten nicht geladen werden: {error}</Notice>}
          {!error && data && alerts.length === 0 && (
            <p className="muted topbar-panel-empty">Zurzeit gibt es keine Warnungen.</p>
          )}
          <AlertList alerts={alerts} />
        </div>
      </div>
    </>
  );
}
