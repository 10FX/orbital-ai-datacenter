import { motion } from "motion/react";
import { useEffect, useMemo } from "react";
import AppHeader from "../app/AppHeader";
import { catalog } from "../engine/catalog";
import { fmt } from "../format";
import { isFr, tr } from "../i18n/tr";
import { runBench, type BenchResult, type Verdict } from "./benchmarks";
import "../app/app.css";
import "../pages/components.css";
import "./validation.css";
import { gapText, verdictLabel } from "./links";

const L = (x: [string, string]) => (isFr() ? x[1] : x[0]);

/** Gap on a log scale from ÷4 to ×4, with the tolerance band shaded. */
function GapBar({ r }: { r: BenchResult }) {
  const pos = (ratio: number) => 50 + (Math.max(-2, Math.min(2, Math.log2(ratio))) / 2) * 50;
  const lo = pos(1 - r.tolerance);
  const hi = pos(1 + r.tolerance);
  return (
    <div className={`gapbar v-${r.verdict}`} role="img" aria-label={`${tr("Engine vs reality", "Moteur vs réalité")}: ${gapText(r)}`}>
      <div className="gapbar-track">
        <span className="gapbar-band" style={{ left: `${lo}%`, width: `${hi - lo}%` }} />
        <span className="gapbar-zero" />
        <motion.span className="gapbar-dot" initial={{ left: "50%" }} whileInView={{ left: `${pos(r.value / r.reality)}%` }} viewport={{ once: true }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />
      </div>
      <div className="gapbar-l">
        <span>÷4</span>
        <span>{tr("reality", "réalité")}</span>
        <span>×4</span>
      </div>
    </div>
  );
}

function Row({ r }: { r: BenchResult }) {
  return (
    <motion.article id={r.id} className="vrow" initial={{ opacity: 0, y: 10 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-40px" }} transition={{ duration: 0.4 }}>
      <div className="vrow-head">
        <div>
          <div className="eyebrow">{r.craft}</div>
          <h3 className="vrow-title">{L(r.title)}</h3>
        </div>
        <span className={`vpill v-${r.verdict}`}>{verdictLabel(r.verdict)}</span>
      </div>
      <div className="vrow-figs">
        <div>
          <div className="vfig num">{fmt(r.reality, r.digits)} <span>{r.unit}</span></div>
          <div className="vfig-l">{r.basis !== "announced" ? tr("Measured", "Mesuré") : tr("Announced", "Annoncé")}</div>
          <div className="vfig-n">{L(r.realityNote)}</div>
        </div>
        <div>
          <div className="vfig num">{fmt(r.value, r.digits)} <span>{r.unit}</span></div>
          <div className="vfig-l">{tr("Engine", "Moteur")} <b className="num">{gapText(r)}</b></div>
          <div className="vfig-n">{L(r.modelNote)}</div>
        </div>
        <GapBar r={r} />
      </div>
      <p className="vrow-read">{L(r.reading)}</p>
      <div className="vrow-src">
        {r.sources.map((s) => {
          const src = catalog.sources[s];
          return src.url ? <a key={s} href={src.url} target="_blank" rel="noreferrer">{src.title}</a> : <span key={s}>{src.title}</span>;
        })}
      </div>
    </motion.article>
  );
}

export default function Validation() {
  const results = useMemo(() => runBench(), []);
  useEffect(() => {
    document.title = tr("Validation · Orbital", "Validation · Orbital");
    // Links from limit sheets and component cards land on one benchmark.
    const id = decodeURIComponent(location.hash.slice(1));
    if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "center" }));
  }, []);
  const count = (v: Verdict) => results.filter((r) => r.verdict === v).length;
  const measured = results.filter((r) => r.basis === "measured");
  const announced = results.filter((r) => r.basis === "announced");
  const training = results.filter((r) => r.basis === "training");
  return (
    <div className="page val-page">
      <AppHeader tab={null} />
      <main className="page-in">
        <div className="page-head">
          <h1 className="page-title">{tr("Validation", "Validation")}</h1>
          <p className="page-sub">
            {tr(
              "The engine recomputes spacecraft that really fly and training runs that really happened, and each result is set against what was measured. Nothing is tuned to fit: every gap is shown as it is.",
              "Le moteur recalcule des engins qui volent vraiment et des entraînements qui ont vraiment eu lieu, et chaque résultat est confronté à la mesure. Rien n'est ajusté pour coller : chaque écart est montré tel quel.",
            )}
          </p>
          <div className="vsum">
            {(["match", "calibrated", "optimistic", "pessimistic"] as Verdict[]).filter((v) => count(v) > 0).map((v) => (
              <div key={v} className={`vsum-i v-${v}`}>
                <span className="num">{count(v)}</span>
                <span>{verdictLabel(v)}</span>
              </div>
            ))}
          </div>
        </div>

        <section className="comp-sec">
          <h2 className="comp-sec-title">{tr("Measured in orbit", "Mesuré en orbite")} <span className="n">{measured.length}</span></h2>
          <div className="vrows">{measured.map((r) => <Row key={r.id} r={r} />)}</div>
        </section>
        <section className="comp-sec">
          <h2 className="comp-sec-title">{tr("Announced designs", "Designs annoncés")} <span className="n">{announced.length}</span></h2>
          <div className="vrows">{announced.map((r) => <Row key={r.id} r={r} />)}</div>
        </section>

        <section className="comp-sec">
          <h2 className="comp-sec-title">{tr("Training runs and links", "Entraînements et liens")} <span className="n">{training.length}</span></h2>
          <div className="vrows">{training.map((r) => <Row key={r.id} r={r} />)}</div>
        </section>

        <section className="comp-sec vnext">
          <h2 className="comp-sec-title">{tr("What it means for the results", "Ce que ça change pour les résultats")}</h2>
          <p>
            {tr(
              "Solar wings are calibrated on iROSA for power per m², and since Dec. 2026 on ROSA and the ISS wings for stiffness: the old 1/L² law made big wings ~5x too soft, so a single satellite now stops on flight heritage (~340 kW, more wing than the ISS) rather than on stiffness (~140 kW before). The light radiator most designs use is still a target: the ISS panels, three times heavier, are the flown alternative, and the optimiser's flight-proven search only uses radiators that have flown. Small demonstrators come out heavier than in reality, which is the safe side. On training, the engine's 30 % MFU matches the best-tuned runs NVIDIA measured in 2026, but it is 2.6x faster than Solar Open's B200 run and twice the fleet average, so training times carry a range up to ×1.75. The 2026 frontier models (DeepSeek V4, Kimi K3, Qwen4, Nemotron 3.5) publish tokens but not their GPU-hours, so they cannot be checked directly. On links the engine is prudent, with half the laser rate already shown in orbit.",
              "Les ailes solaires sont calées sur iROSA pour la puissance par m², et depuis déc. 2026 sur ROSA et les ailes de l'ISS pour la rigidité : l'ancienne loi en 1/L² rendait les grandes ailes ~5 fois trop souples, donc un satellite seul s'arrête désormais sur l'expérience de vol (~340 kW, plus d'ailes que l'ISS) et non plus sur la rigidité (~140 kW avant). Le radiateur léger qu'utilisent la plupart des designs reste une cible : les panneaux de l'ISS, trois fois plus lourds, sont l'alternative qui a volé, et la recherche « éprouvé en vol » de l'optimiseur n'utilise que des radiateurs qui ont volé. Les petits démonstrateurs ressortent plus lourds qu'en réalité, ce qui est le côté prudent. Pour l'entraînement, les 30 % de MFU du moteur collent aux meilleurs entraînements mesurés par NVIDIA en 2026, mais il va 2,6 fois plus vite que Solar Open sur B200 et deux fois plus que la moyenne du parc : les durées portent donc une fourchette jusqu'à ×1,75. Les modèles de pointe de 2026 (DeepSeek V4, Kimi K3, Qwen4, Nemotron 3.5) publient leurs tokens mais pas leurs heures-GPU : on ne peut pas les vérifier directement. Pour les liens, le moteur est prudent, avec la moitié du débit laser déjà montré en orbite.",
            )}
          </p>
        </section>
      </main>
    </div>
  );
}
