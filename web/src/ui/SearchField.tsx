import { useEffect, useRef, useState } from "react";
import { tr } from "../i18n/tr";
import "./controls.css";

/** A round search button that opens into a text field, and closes when left empty. */
export default function SearchField({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [open, setOpen] = useState(!!value);
  const input = useRef<HTMLInputElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (!first.current && open) input.current?.focus({ preventScroll: true });
    first.current = false;
  }, [open]);
  const shut = () => {
    onChange("");
    setOpen(false);
    go.current?.focus({ preventScroll: true });
  };
  return (
    <div className="srch" role="search" data-open={open || undefined}
      onBlur={(e) => { if (!value && !e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <button ref={go} type="button" className="srch-go" aria-label={label} title={open ? undefined : label} aria-expanded={open} onClick={() => (open ? input.current?.focus() : setOpen(true))}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.3-4.3" /></svg>
      </button>
      <input ref={input} type="text" enterKeyHint="search" value={value} placeholder={label} aria-label={label} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); shut(); } }} />
      <button type="button" className="srch-x" aria-label={tr("Clear the search", "Effacer la recherche")} onClick={shut}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>
  );
}
