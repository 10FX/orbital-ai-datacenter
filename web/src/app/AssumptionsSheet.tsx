// Header button and sheet for the global assumptions: a few multipliers on the catalogue's most
// uncertain figures, applied to every app page at once.
import { useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { KNOBS, type Assumptions } from "../engine/assumptions";
import { fmt } from "../format";
import { isFr, tr } from "../i18n/tr";
import { changedCount, getAssumptions, setAssumptions } from "./assumptions";
import "../explain/sheet.css";

const L = (x: [string, string]) => (isFr() ? x[1] : x[0]);
const times = (m: number) => `×${fmt(m, m < 1 ? 2 : m < 10 ? 2 : 1)}`;

export default function AssumptionsButton() {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Assumptions>({});
  const n = changedCount();
  const show = () => {
    setDraft({ ...getAssumptions() });
    setOpen(true);
  };
  return (
    <>
      <button className={`icon-btn hyp-btn ${n ? "on" : ""}`} onClick={show} title={tr("Assumptions", "Hypothèses")} aria-label={tr("Assumptions", "Hypothèses")}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></svg>
        {n ? <span className="hyp-dot num">{n}</span> : null}
      </button>
      {createPortal(
        <AnimatePresence>
          {open ? (
            <motion.div key="as" className="ls-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)}>
              <motion.aside className="ls" role="dialog" aria-modal="true" aria-label={tr("Assumptions", "Hypothèses")} initial={{ x: 32, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 32, opacity: 0 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }} onClick={(e) => e.stopPropagation()}>
                <button className="ls-close" onClick={() => setOpen(false)} aria-label={tr("Close", "Fermer")}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
                <div className="eyebrow">{tr("Whole app", "Toute l'appli")}</div>
                <h2 className="ls-title">{tr("Assumptions", "Hypothèses")}</h2>
                <p className="ls-lead">
                  {tr(
                    "Move the figures the model is least sure of. Every page (satellites, orbit, optimiser, components) is recomputed with them. The shaded band is today's plausible range.",
                    "Faites varier les chiffres dont le modèle est le moins sûr. Toutes les pages (satellites, orbite, optimiseur, composants) sont recalculées avec. La bande grisée est la fourchette plausible aujourd'hui.",
                  )}
                </p>
                <div className="hyp-knobs">
                  {KNOBS.map((k) => {
                    const v = draft[k.id] ?? 1;
                    const lo = Math.log(k.min), span = Math.log(k.max) - lo;
                    const pos = (x: number) => `${((Math.log(x) - lo) / span) * 100}%`;
                    return (
                      <div key={k.id} className="hyp-knob">
                        <div className="hyp-top">
                          <span>{L(k.label)}</span>
                          <b className={`num ${Math.abs(v - 1) > 1e-6 ? "chg" : ""}`}>{times(v)}</b>
                        </div>
                        <div className="hyp-track">
                          <span className="hyp-band" style={{ left: pos(k.low), width: `calc(${pos(k.high)} - ${pos(k.low)})` }} />
                          <span className="hyp-one" style={{ left: pos(1) }} />
                          <input type="range" min={0} max={1000} value={Math.round(((Math.log(v) - lo) / span) * 1000)} aria-label={L(k.label)}
                            onChange={(e) => {
                              let m = Math.exp(lo + (Number(e.target.value) / 1000) * span);
                              if (Math.abs(Math.log(m)) < 0.03) m = 1; // snaps to the published figure
                              setDraft({ ...draft, [k.id]: Number(m.toPrecision(3)) });
                            }} />
                        </div>
                        <p className="hyp-note">{L(k.note)}</p>
                      </div>
                    );
                  })}
                </div>
                <div className="hyp-foot">
                  <button className="btn btn-ghost btn-sm" onClick={() => setDraft({})}>{tr("Back to published figures", "Revenir aux chiffres publiés")}</button>
                  <button className="btn btn-primary btn-sm" onClick={() => { setOpen(false); setAssumptions(draft); }}>{tr("Apply", "Appliquer")}</button>
                </div>
              </motion.aside>
            </motion.div>
          ) : null}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
