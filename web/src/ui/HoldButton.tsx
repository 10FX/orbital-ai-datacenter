import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { tr } from "../i18n/tr";
import "./controls.css";

const HOLD_MS = 850;

/**
 * An action that cannot be undone: press and hold (mouse, finger, Enter or Space) until it fills.
 * A short press only says to hold. Assistive tools that send a bare click confirm with a second one.
 */
export default function HoldButton({ onConfirm, label, icon, className = "" }: { onConfirm: () => void; label: string; icon?: ReactNode; className?: string }) {
  const [holding, setHolding] = useState(false);
  const [hint, setHint] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const hintTimer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const armed = useRef(false);
  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(hintTimer.current); }, []);

  const showHint = (ms: number) => {
    setHint(true);
    clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => { setHint(false); armed.current = false; }, ms);
  };
  const start = () => {
    if (held.current) return;
    held.current = true;
    setHolding(true);
    timer.current = window.setTimeout(() => {
      held.current = false;
      setHolding(false);
      onConfirm();
    }, HOLD_MS);
  };
  const stop = (say: boolean) => {
    if (!held.current) return;
    held.current = false;
    clearTimeout(timer.current);
    setHolding(false);
    if (say) showHint(1800);
  };
  const isKey = (k: string) => k === "Enter" || k === " ";
  const hold = tr("Hold to confirm", "Maintenir");

  return (
    <button
      type="button"
      className={`hold ${icon ? "hold-icon" : ""} ${className}`}
      style={{ "--hold": `${HOLD_MS}ms` } as CSSProperties}
      data-holding={holding || undefined}
      aria-label={`${label} (${tr("press and hold", "maintenir appuyé")})`}
      title={icon ? `${label} (${tr("press and hold", "maintenir appuyé")})` : undefined}
      onPointerDown={(e) => { if (e.button === 0) start(); }}
      onPointerUp={() => stop(true)}
      onPointerLeave={() => stop(false)}
      onPointerCancel={() => stop(false)}
      onContextMenu={(e) => { if (held.current) e.preventDefault(); }}
      onKeyDown={(e) => { if (isKey(e.key)) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) start(); } }}
      onKeyUp={(e) => { if (isKey(e.key)) { e.preventDefault(); stop(true); } }}
      onBlur={() => stop(false)}
      onClick={(e) => {
        e.stopPropagation();
        if (e.detail !== 0) return;
        if (armed.current) return onConfirm();
        armed.current = true;
        showHint(5000);
      }}
    >
      {icon ? (
        <>
          <svg className="hold-ring" viewBox="0 0 28 28" aria-hidden><circle cx="14" cy="14" r="12.5" pathLength={1} /></svg>
          {icon}
          {hint || holding ? <span className="hold-tip" role="status">{hold}</span> : null}
        </>
      ) : (
        <>
          <span className="hold-fill" aria-hidden />
          <span className="hold-stack">
            <span aria-hidden={hint || holding}>{label}</span>
            <span aria-hidden={!(hint || holding)}>{hold}</span>
          </span>
        </>
      )}
    </button>
  );
}
