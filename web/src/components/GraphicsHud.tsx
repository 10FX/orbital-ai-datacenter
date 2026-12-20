// Graphics level, frame rate and (in fly views) the controls, folded into one small button
// in the control bar of each 3D view. Extra options (scale grid…) go in the same menu.
import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { tr } from "../i18n/tr";
import { MotionContext, type OrbitalMotion } from "./orbitalMotion";
import { LEVELS, onFps, setLevel, useGraphics, type Level } from "./graphics";

const NAME: Record<Level, () => string> = {
  low: () => tr("Low", "Bas"),
  mid: () => tr("Mid", "Moyen"),
  high: () => tr("High", "Élevé"),
  ultra: () => "Ultra",
};

function PassControls({ motion }: { motion: OrbitalMotion }) {
  // Updates live only while the settings popover is open.
  const [, refresh] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => refresh(v => v + 1), 140);
    return () => clearInterval(id);
  }, []);
  const fraction = motion.phase / (2 * Math.PI);
  const shadow = 50 * motion.orbit.eclipse_fraction;
  const phase = motion.light < .5 ? tr("Eclipse", "Éclipse") :
    motion.elevation < 0 ? tr("Night below", "Nuit au sol") : tr("Daylight", "Jour");
  const seconds = motion.speed ? Math.round(motion.period / motion.speed) : 0;
  const duration = seconds >= 60 ? Math.floor(seconds/60) + " min " + seconds%60 + " s" : seconds + " s";
  return (
    <div className="pass-controls">
      <div className="gfx-pop-row">
        <span>{tr("Orbital speed", "Survol orbital")}</span>
        <span className={motion.light < .5 ? "dark-pass" : ""}>{phase}</span>
      </div>
      <div className="lang gfx-levels" role="group" aria-label={tr("Orbital speed", "Vitesse de survol")}>
        {[0, 1, 30, 90, 180].map(speed =>
          <button key={speed} aria-pressed={motion.speed === speed} className={motion.speed === speed ? "on" : ""}
            onClick={() => { motion.setSpeed(speed); refresh(v => v+1); }}>
            {speed ? "×" + speed : "Pause"}
          </button>)}
      </div>
      <input type="range" min={0} max={1000} value={Math.round(1000 * fraction)}
        aria-label={tr("Orbital position", "Position sur l’orbite")}
        aria-valuetext={Math.round(360 * fraction) + "° · " + phase}
        style={{background: shadow > 0 ? `linear-gradient(90deg, #efb86a, #de9e56 ${49-shadow}%, #466493 ${50-shadow}%, #466493 ${50+shadow}%, #de9e56 ${51+shadow}%, #efb86a)` : "#efb86a"}}
        onChange={e => { motion.seek(e.currentTarget.valueAsNumber/1000); refresh(v => v+1); }}/>
      <div className="gfx-pop-row">
        <span>{seconds ? tr("Orbit in ", "Tour en ") + duration : tr("Paused", "En pause")}</span>
        {shadow > 0 ?
          <button className="pass-jump" onClick={() => { motion.seek(.5); refresh(v=>v+1); }}>
            {tr("See eclipse", "Voir l’éclipse")}
          </button> : <span>{tr("No eclipse", "Sans éclipse")}</span>}
      </div>
    </div>
  );
}

/** `fly`: the menu also says how to move through the scene. */
export default function GraphicsHud({ fly = false, children }: { fly?: boolean; children?: ReactNode }) {
  const { level } = useGraphics();
  const motion = useContext(MotionContext);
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
          {fly && motion && <PassControls motion={motion} />}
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
