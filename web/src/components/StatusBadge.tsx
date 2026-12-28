import type { ImportStatus } from "../api.ts";
import { AlertIcon, CheckIcon, PauseIcon, RefreshIcon } from "./Icons.tsx";

/** Import state with icon + label (never color alone). */
export function StatusBadge({ status }: { status: ImportStatus | undefined }) {
  if (!status) return <span className="badge badge-neutral">Unbekannt</span>;
  if (status.running)
    return (
      <span className="badge badge-running">
        <RefreshIcon spinning /> {status.refilling ? "Lädt Lücken nach" : "Import läuft"}
      </span>
    );
  if (status.lastRun?.result === "error")
    return (
      <span className="badge badge-error">
        <AlertIcon /> Fehler
      </span>
    );
  if (!status.enabled)
    return (
      <span className="badge badge-neutral">
        <PauseIcon /> Deaktiviert
      </span>
    );
  if (status.lastRun?.result === "success")
    return (
      <span className="badge badge-ok">
        <CheckIcon /> OK
      </span>
    );
  return <span className="badge badge-neutral">Wartet auf ersten Import</span>;
}
