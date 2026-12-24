import { Link } from "react-router-dom";
import type { Alert } from "../api.ts";
import { formatDateTime } from "../format.ts";
import { Notice } from "./Field.tsx";
import { AlertIcon } from "./Icons.tsx";

/** The active warnings, or nothing. `linked` names the plant with a link to its page. */
export function AlertList({ alerts, linked = true }: { alerts: Alert[]; linked?: boolean }) {
  if (alerts.length === 0) return null;
  return (
    <section className="stack" aria-label="Aktuelle Warnungen">
      {alerts.map((a) => (
        <Notice key={`${a.installationId}|${a.kind}|${a.text}`} kind="warn">
          <AlertIcon />
          <div>
            {linked && (
              <>
                <Link to={`/installations/${a.installationId}`}>{a.installation}</Link>:{" "}
              </>
            )}
            {a.text}
            <div className="muted">Gemeldet am {formatDateTime(a.since)}</div>
          </div>
        </Notice>
      ))}
    </section>
  );
}
