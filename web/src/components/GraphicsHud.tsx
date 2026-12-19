// Graphics level, frame rate and (in fly views) the controls, folded into one small button
// in the control bar of each 3D view. Extra options (scale grid…) go in the same menu.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { tr } from "../i18n/tr";
import { LEVELS, onFps, setLevel, useGraphics, type Level } from "./graphics";

const NAME: Record<Level, () => string> = {
  low: () => tr("Low", "Bas"),
  mid: () => tr("Mid", "Moyen"),
  high: () => tr("High", "Élevé"),
  ultra: () => "Ultra",
};

/** `fly`: the menu also says how to move through the scene. */
export default function GraphicsHud({ fly = false, children }: { fly?: boolean; children?: ReactNode }) {
  const { level } = useGraphics();
  const [open, setOpen] = useState(false);
  const el = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // Written straight into the DOM: no React render per update.
  useEffect(
    () =>
      onFps((v) => {
        const n = el.current;
        if (!n) return;
        n.textContent = v > 0 ? String(Math.round(v)) : "–";
        n.dataset.tone = v === 0 ? "" : v >= 50 ? "ok" : v >= 28 ? "warn" : "bad";
      }),
    [],
  );
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="gfx-hud" ref={box}>
      <button className="gfx-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={tr("Display settings", "Réglages d'affichage")} title={tr("Display settings", "Réglages d'affichage")}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
        {NAME[level]()}
      </button>
      {open ? (
        <div className="gfx-pop" role="dialog" aria-label={tr("Display settings", "Réglages d'affichage")}>
          <div className="gfx-pop-row">
            <span className="gfx-pop-l">{tr("Graphics", "Graphismes")}</span>
            <span className="gfx-fps" aria-label={tr("Frames per second", "Images par seconde")}>
              <span ref={el} className="num">–</span> FPS
            </span>
          </div>
          <div className="lang gfx-levels" role="group" aria-label={tr("Graphics quality", "Qualité graphique")}>
            {LEVELS.map((l) => (
              <button key={l} className={level === l ? "on" : ""} onClick={() => setLevel(l)}>
                {NAME[l]()}
              </button>
            ))}
          </div>
          {children ? <div className="gfx-pop-extra">{children}</div> : null}
          {fly ? (
            <p className="gfx-pop-help">
              {tr(
                "Left drag turns, middle drag moves, wheel zooms, double-click centres on a part. W / S up and down, A / D sideways, Shift faster; hold the right button to aim with the mouse.",
                "Clic gauche glissé : tourner, clic molette : déplacer, molette : zoom, double-clic : centrer sur une pièce. Z / S monter et descendre, Q / D sur les côtés, Maj plus vite ; clic droit maintenu pour viser à la souris.",
              )}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
