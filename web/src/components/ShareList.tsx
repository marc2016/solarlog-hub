import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, type Share } from "../api.ts";
import { formatDate } from "../format.ts";
import { Notice } from "./Field.tsx";

/** Browsers offer the clipboard API only with HTTPS, which a hub at home rarely has. */
async function copy(input: HTMLInputElement): Promise<boolean> {
  input.select();
  try {
    await navigator.clipboard.writeText(input.value);
    return true;
  } catch {
    return document.execCommand("copy");
  }
}

interface ListProps {
  shares: Share[];
  /** Names the installation of each link. */
  showInstallation?: boolean;
  onRevoked: (id: string) => void;
}

/** Public links with their expiry, to copy and to revoke. */
export function ShareList({ shares, showInstallation, onRevoked }: ListProps) {
  return (
    <ul className="share-list">
      {shares.map((s) => (
        <ShareItem
          key={s.id}
          share={s}
          showInstallation={showInstallation}
          onRevoked={() => onRevoked(s.id)}
        />
      ))}
    </ul>
  );
}

function ShareItem(props: { share: Share; showInstallation?: boolean; onRevoked: () => void }) {
  const { share, showInstallation, onRevoked } = props;
  const input = useRef<HTMLInputElement>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = `${window.location.origin}/share/${share.token}`;
  const name = share.name || "Ohne Namen";

  const revoke = async () => {
    setBusy(true);
    try {
      await api("DELETE", `/api/shares/${share.id}`);
      onRevoked();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  const copyLink = async () => {
    const ok = await copy(input.current!);
    setCopied(ok);
    setError(ok ? null : "Kopieren ging nicht. Bitte kopiere den Link von Hand.");
  };

  return (
    <li aria-label={name}>
      <div>
        <strong>{name}</strong>
        {showInstallation && (
          <>
            {" · "}
            {share.installationId === null ? (
              "Alle Anlagen"
            ) : (
              <Link to={`/installations/${share.installationId}`}>{share.installation}</Link>
            )}
          </>
        )}
        <div className={share.expired ? "err-text" : "muted"}>
          {share.expiresOn === null
            ? "Unbegrenzt gültig"
            : share.expired
              ? `Abgelaufen, galt bis ${formatDate(share.expiresOn)}`
              : `Gültig bis ${formatDate(share.expiresOn)}`}
        </div>
      </div>
      {asking ? (
        <div className="secret-row">
          <span className="secret-state">
            {share.expired ? "Aus der Liste entfernen?" : "Der Link funktioniert dann nie wieder."}
          </span>
          <button type="button" className="btn" onClick={() => setAsking(false)}>
            Abbrechen
          </button>
          <button
            type="button"
            className="btn btn-danger-solid"
            disabled={busy}
            onClick={() => void revoke()}
          >
            {share.expired ? "Ja, entfernen" : "Ja, widerrufen"}
          </button>
        </div>
      ) : (
        <div className="secret-row">
          {!share.expired && (
            <>
              <input
                ref={input}
                type="text"
                readOnly
                aria-label={`Link ${name}`}
                value={url}
                onFocus={(e) => e.target.select()}
              />
              <button type="button" className="btn" onClick={() => void copyLink()}>
                {copied ? "Kopiert" : "Kopieren"}
              </button>
            </>
          )}
          <button type="button" className="btn btn-ghost btn-danger" onClick={() => setAsking(true)}>
            {share.expired ? "Entfernen" : "Widerrufen"}
          </button>
        </div>
      )}
      {error && <Notice kind="error">{error}</Notice>}
    </li>
  );
}
