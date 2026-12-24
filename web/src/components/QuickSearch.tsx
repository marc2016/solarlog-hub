import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, type Installation } from "../api.ts";
import { searchByName } from "../search.ts";
import { Notice } from "./Field.tsx";
import { SearchIcon } from "./Icons.tsx";

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** The search in the header: finds an installation by name and opens its page. */
export function QuickSearch() {
  const navigate = useNavigate();
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [installations, setInstallations] = useState<Installation[]>();
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const hits = searchByName(installations ?? [], query);
  const selected = hits[Math.min(active, hits.length - 1)];

  const load = async () => {
    try {
      setInstallations(await api<Installation[]>("GET", "/api/installations"));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    // Makes the browser focus the field as soon as the popover opens; React does not render the attribute.
    input.current?.setAttribute("autofocus", "");
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      const combination = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";
      const slash = e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target);
      if ((!combination && !slash) || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      if (!panel.current?.matches(":popover-open")) panel.current?.showPopover();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (selected) document.getElementById(`search-${selected.id}`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const onInputKey = (e: KeyboardEvent) => {
    if (hits.length === 0 || !selected) return;
    const index = hits.indexOf(selected);
    if (e.key === "ArrowDown") setActive((index + 1) % hits.length);
    else if (e.key === "ArrowUp") setActive((index - 1 + hits.length) % hits.length);
    else if (e.key === "Enter") {
      panel.current?.hidePopover();
      navigate(`/installations/${selected.id}`);
    } else return;
    e.preventDefault();
  };

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost search-button"
        popoverTarget="search-panel"
        aria-label="Anlage suchen"
        aria-keyshortcuts="/ Control+K Meta+K"
        title="Anlage suchen (Taste / oder Strg+K)"
      >
        <SearchIcon />
      </button>
      <div
        ref={panel}
        id="search-panel"
        className="topbar-panel"
        popover="auto"
        // Not onToggle: that event is skipped when the search closes and opens again at once.
        onBeforeToggle={(e) => {
          if (e.newState !== "open") return;
          setQuery("");
          setActive(0);
          void load();
        }}
      >
        <div className="stack">
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-label="Anlage suchen"
            aria-expanded={hits.length > 0}
            aria-controls="search-hits"
            aria-autocomplete="list"
            aria-activedescendant={selected && `search-${selected.id}`}
            placeholder="Name der Anlage"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onInputKey}
          />
          {error && <Notice kind="error">Anlagen konnten nicht geladen werden: {error}</Notice>}
          {!error && installations && hits.length === 0 && (
            <p className="muted topbar-panel-empty" role="status">
              {installations.length === 0 ? "Es gibt noch keine Anlagen." : "Keine Anlage gefunden."}
            </p>
          )}
          <div id="search-hits" className="search-hits" role="listbox" aria-label="Anlagen">
            {hits.map((inst) => (
              <Link
                key={inst.id}
                id={`search-${inst.id}`}
                to={`/installations/${inst.id}`}
                role="option"
                aria-selected={inst === selected}
                tabIndex={-1}
                onClick={() => panel.current?.hidePopover()}
              >
                <span>{inst.name}</span>
                {inst.observed && <span className="muted">Beobachtet</span>}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
