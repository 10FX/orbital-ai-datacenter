import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import "./controls.css";

const CLOSE_MS = 240;
const EDGE = 8;

/**
 * A button whose own outline opens into a menu, and folds back into the button. The button stays in
 * place on top of the panel, as its first line, and closes it.
 */
export default function MorphMenu({ button, label, className = "", width, align = "right", block = false, light = false, role = "menu", children }: {
  button: ReactNode; label: string; className?: string;
  /** Panel width in px; as wide as the button when `block`. */
  width?: number; align?: "left" | "right"; block?: boolean;
  /** The button is filled with white: the panel starts from that colour. */
  light?: boolean;
  role?: "menu" | "dialog";
  children: (close: () => void) => ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const [shown, setShown] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const lift = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);

  const close = useCallback((refocus = true) => {
    setShown(false);
    if (refocus && box.current?.contains(document.activeElement)) btn.current?.focus({ preventScroll: true });
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMounted(false), CLOSE_MS);
  }, []);
  const toggle = () => {
    if (shown) return close();
    clearTimeout(timer.current);
    setMounted(true);
    setShown(true);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  // Measure once mounted: one edge aligned with the button, kept on screen (or in its panel), and clipped to the button's outline.
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const l = lift.current, b = btn.current;
    if (!mounted || !l || !b) return setReady(false);
    const r = b.getBoundingClientRect();
    const w = l.offsetWidth;
    const pane = b.closest(".panel")?.getBoundingClientRect(); // side panels clip what leaves them
    const min = (pane?.left ?? 0) + EDGE, max = (pane?.right ?? document.documentElement.clientWidth) - w - EDGE;
    const left = block ? r.left : Math.max(min, Math.min(align === "left" ? r.left : r.right - w, max));
    l.style.left = `${left - r.left}px`;
    l.style.setProperty("--mm-l", `${Math.max(0, r.left - left)}px`);
    l.style.setProperty("--mm-r", `${Math.max(0, left + w - r.right)}px`);
    l.style.setProperty("--mm-b", `${Math.max(0, l.offsetHeight - r.height)}px`);
    void getComputedStyle(l.firstElementChild!).clipPath; // start from the button before opening
    setReady(true);
  }, [mounted, align, block]);

  useEffect(() => {
    if (!shown) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    window.addEventListener("pointerdown", out);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", out);
      window.removeEventListener("keydown", key, true);
    };
  }, [shown, close]);

  const arrows = (e: React.KeyboardEvent) => {
    if (role !== "menu" || !shown || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const items = [...(lift.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
    if (!items.length) return;
    e.preventDefault();
    const i = items.indexOf(document.activeElement as HTMLElement);
    const to = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : e.key === "ArrowDown" ? (i + 1) % items.length : (i <= 0 ? items.length : i) - 1;
    items[to].focus();
  };

  return (
    <div className={`mm ${block ? "block" : ""}`} ref={box} data-open={mounted || undefined} onKeyDown={arrows}>
      <button ref={btn} type="button" className={`mm-btn ${className}`} onClick={toggle} aria-expanded={shown} aria-haspopup={role} aria-label={label} title={label}>
        {button}
      </button>
      {mounted ? (
        <div ref={lift} className="mm-lift" data-shown={(shown && ready) || undefined} style={{ width: block ? "100%" : width, ...(light ? { "--mm-from": "var(--text)" } : null) } as CSSProperties}>
          <div className="mm-panel" role={role} aria-label={label} style={{ paddingTop: btn.current?.offsetHeight }}>
            <div className="mm-body">{children(() => close())}</div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
