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

export default function GraphicsHud() {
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
