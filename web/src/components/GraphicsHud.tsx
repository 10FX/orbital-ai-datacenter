// Frame rate and graphics level, shown in the control bar of each 3D view.
import { useEffect, useRef } from "react";
import { tr } from "../i18n/tr";
import { LEVELS, onFps, setLevel, useGraphics, type Level } from "./graphics";

const NAME: Record<Level, () => string> = {
  low: () => tr("Low", "Bas"),
  mid: () => tr("Mid", "Moyen"),
  high: () => tr("High", "Élevé"),
  ultra: () => "Ultra",
};

/** `fly`: also shows the keyboard keys to move through the scene. */
export default function GraphicsHud({ fly = false }: { fly?: boolean }) {
  const { level } = useGraphics();
  const el = useRef<HTMLSpanElement>(null);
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
  return (
    <div className="gfx-hud">
      {fly ? (
        <span className="kbd-hint" aria-label={tr("W / S (Z / S on AZERTY) move up and down, A / D (Q / D on AZERTY) left and right, the wheel goes forward and back, Shift faster. Hold the right button to aim with the mouse. Left drag turns, middle drag moves, double-click centres on a part.", "Z / S : monter et descendre, Q / D : gauche et droite, molette : avancer et reculer, Maj plus vite. Maintiens le clic droit pour viser à la souris. Clic gauche glissé : tourner, clic molette : déplacer, double-clic : centrer sur une pièce.")}>
          <kbd>{tr("WASD", "ZQSD")}</kbd>+<kbd>{tr("Wheel", "Molette")}</kbd>
        </span>
      ) : null}
      <span className="gfx-fps" aria-label={tr("Frames per second", "Images par seconde")}>
        <span ref={el} className="num">–</span> FPS
      </span>
      <div className="lang gfx-levels" role="group" aria-label={tr("Graphics quality", "Qualité graphique")}>
        {LEVELS.map((l) => (
          <button key={l} className={level === l ? "on" : ""} onClick={() => setLevel(l)}>
            {NAME[l]()}
          </button>
        ))}
      </div>
    </div>
  );
}
