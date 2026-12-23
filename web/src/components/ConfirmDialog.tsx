import { useEffect, useRef, type ReactNode } from "react";

/** Modal confirmation built on <dialog>. */
export function ConfirmDialog(props: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) d.showModal();
    if (!props.open && d.open) d.close();
  }, [props.open]);

  return (
    <dialog ref={ref} className="dialog" onCancel={props.onCancel} aria-labelledby="dialog-title">
      <h2 id="dialog-title">{props.title}</h2>
      <div className="dialog-body">{props.children}</div>
      <div className="actions" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn" onClick={props.onCancel}>
          Abbrechen
        </button>
        <button
          type="button"
          className={`btn ${props.danger ? "btn-danger-solid" : "btn-primary"}`}
          onClick={props.onConfirm}
          autoFocus
        >
          {props.confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
