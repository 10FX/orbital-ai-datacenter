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
        <span className="kbd-hint" aria-label={tr("Move: W A S D (Z Q S D on AZERTY), R / F up and down, Shift faster", "Se déplacer : Z Q S D (W A S D en QWERTY), R / F monter et descendre, Maj plus vite")}>
          <kbd>{tr("WASD", "ZQSD")}</kbd> <kbd>R</kbd><kbd>F</kbd>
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
