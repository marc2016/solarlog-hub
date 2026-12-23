import { useState } from "react";

export type SecretState = { mode: "keep" } | { mode: "set"; value: string } | { mode: "clear" };

/** Write-only secret: shows only whether one is stored; keeps it unless replaced or cleared. */
export function SecretInput(props: {
  id: string;
  isSet: boolean;
  value: SecretState;
  onChange: (s: SecretState) => void;
  invalid?: boolean;
  placeholder?: string;
}) {
  const [editing, setEditing] = useState(!props.isSet);
  const { value, onChange } = props;

  if (!editing && props.isSet) {
    return (
      <div className="secret-row">
        <span className="secret-state" id={props.id}>
          {value.mode === "clear" ? "Wird beim Speichern entfernt" : "•••••••• gespeichert"}
        </span>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setEditing(true);
            onChange({ mode: "set", value: "" });
          }}
        >
          Ändern
        </button>
        {value.mode === "clear" ? (
          <button type="button" className="btn btn-ghost" onClick={() => onChange({ mode: "keep" })}>
            Rückgängig
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-ghost btn-danger"
            onClick={() => onChange({ mode: "clear" })}
          >
            Entfernen
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="secret-row">
      <input
        id={props.id}
        type="password"
        autoComplete="new-password"
        placeholder={props.placeholder}
        aria-invalid={props.invalid || undefined}
        value={value.mode === "set" ? value.value : ""}
        onChange={(e) => onChange({ mode: "set", value: e.target.value })}
      />
      {props.isSet && (
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            setEditing(false);
            onChange({ mode: "keep" });
          }}
        >
          Abbrechen
        </button>
      )}
    </div>
  );
}

/** API payload value: undefined keeps the stored secret, "" clears it. */
export function secretPayload(s: SecretState): string | undefined {
  if (s.mode === "keep") return undefined;
  if (s.mode === "clear") return "";
  return s.value;
}
