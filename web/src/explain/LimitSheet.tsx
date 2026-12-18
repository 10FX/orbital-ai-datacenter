// The detail sheet a limit opens when clicked: definition, why it exists, the formula, the
// computation with this design's own numbers, an uncertainty range, levers and sources.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { catalog } from "../engine/catalog";
import { fmt, ratioColor } from "../format";
import { isFr, tr } from "../i18n/tr";
import type { Explanation, Txt } from "./explain";
import "./sheet.css";
import { BenchLines, LIMIT_BENCH } from "../validation/links";
import { VERDICT_MODES } from "../engine/rules";

/** Kind of constraint and the verdicts it blocks (catalog.rules), for a limit id the rules know. */
function KindLine({ id }: { id: string }) {
  const rule = catalog.rules.limits[id];
  if (!rule) return null;
  const kind = catalog.rules.constraint_kinds[rule.kind];
  const blocks = rule.blocks ?? kind.blocks;
  const fr = isFr();
  const modes = VERDICT_MODES.filter((m) => blocks.includes(m)).map((m) => (fr ? catalog.rules.verdict_modes[m].fr : catalog.rules.verdict_modes[m].en));
  const where = modes.length
    ? tr(`Blocks a design in: ${modes.join(", ")}.`, `Bloque un design dans : ${modes.join(", ")}.`)
    : tr("Never blocks: shown as a marker.", "Ne bloque jamais : affichée comme repère.");
  const why = rule.blocks ? (fr ? rule.why_fr : rule.why) : undefined;
  return (
    <section>
      <h3>{tr("Kind of constraint", "Type de contrainte")}</h3>
      <p className="ls-p">
        <b>{fr ? kind.fr : kind.en}</b>. {fr ? kind.about_fr : kind.about} {where}
        {why ? ` ${why}` : ""}
      </p>
    </section>
  );
}

export interface SheetData {
  title: string;
  ex: Explanation;
  /** The bar the user clicked, shown again at the top. */
  head?: { value: string; limit: string; ratio: number };
  /** Limit or check id: shows which real spacecraft its physics was checked against. */
  id?: string;
}

const L = (x: Txt) => (isFr() ? x[1] : x[0]);
const UNIT: Record<string, Txt> = { days: ["days", "jours"], "Gbit/s": ["Gbit/s", "Gbit/s"] };

function RangeBar({ r }: { r: NonNullable<Explanation["range"]> }) {
  const lo = Math.min(r.low, r.high), hi = Math.max(r.low, r.high);
  const span = Math.max(1e-12, hi - lo);
  const pos = ((r.mid - lo) / span) * 100;
  const u = UNIT[r.unit] ? L(UNIT[r.unit]) : r.unit;
  const d = (x: number) => fmt(x, Math.abs(x) < 10 ? 2 : 0);
  return (
    <div className="ls-range">
      <div className="ls-range-track">
        <span className="ls-range-mid" style={{ left: `${pos}%` }} />
      </div>
      <div className="ls-range-labels num">
        <span><b>{d(r.low)}</b> {u}<em>{tr("low", "bas")}</em></span>
        <span className="mid"><b>{d(r.mid)}</b> {u}<em>{tr("engine", "moteur")}</em></span>
        <span className="hi"><b>{d(r.high)}</b> {u}<em>{tr("high", "haut")}</em></span>
      </div>
      <p className="ls-p muted">{L(r.note)}</p>
    </div>
  );
}

export default function LimitSheet({ data, onClose }: { data: SheetData | null; onClose: () => void }) {
  useEffect(() => {
    if (!data) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [data, onClose]);

  // Rendered on <body>: the side panels create their own stacking context, under the header.
  return createPortal(
    <AnimatePresence>
      {data ? (
        <motion.div key="ls" className="ls-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onClick={onClose}>
          <motion.aside
            className="ls"
            role="dialog"
            aria-modal="true"
            aria-label={data.title}
            initial={{ x: 32, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 32, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
          >
            <button className="ls-close" onClick={onClose} aria-label={tr("Close", "Fermer")}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
            <div className="eyebrow">{tr("Limit", "Limite")}</div>
            <h2 className="ls-title">{data.title}</h2>
            {data.head ? (
              <div className="ls-head">
                <span className="num"><b>{data.head.value}</b> / {data.head.limit}</span>
                <span className="ls-pct num" style={{ color: ratioColor(data.head.ratio) }}>{fmt(data.head.ratio * 100, 0)} %</span>
              </div>
            ) : null}
            <p className="ls-lead">{L(data.ex.what)}</p>

            <section>
              <h3>{tr("Why it exists", "Pourquoi elle existe")}</h3>
              <p className="ls-p">{L(data.ex.why)}</p>
            </section>

            {data.id ? <KindLine id={data.id} /> : null}

            {data.ex.formula.length ? (
              <section>
                <h3>{tr("Formula", "Formule")}</h3>
                <pre className="ls-formula">{data.ex.formula.join("\n")}</pre>
              </section>
            ) : null}

            {data.ex.steps.length ? (
              <section>
                <h3>{tr("With this design", "Avec ce design")}</h3>
                <dl className="ls-steps">
                  {data.ex.steps.map((s, i) => (
                    <div key={i}>
                      <dt>{L(s.label)}</dt>
                      <dd className="num">{s.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : null}

            {data.ex.range ? (
              <section>
                <h3>{tr("Range", "Fourchette")}</h3>
                <RangeBar r={data.ex.range} />
              </section>
            ) : null}

            {data.id && LIMIT_BENCH[data.id] ? (
              <section>
                <h3>{tr("Checked against reality", "Comparé à la réalité")}</h3>
                <BenchLines ids={LIMIT_BENCH[data.id]} />
              </section>
            ) : null}

            {L(data.ex.levers) ? (
              <section>
                <h3>{tr("How to push it back", "Comment la repousser")}</h3>
                <p className="ls-p">{L(data.ex.levers)}</p>
              </section>
            ) : null}

            {data.ex.caveat ? (
              <section>
                <h3>{tr("What the model leaves out", "Ce que le modèle laisse de côté")}</h3>
                <p className="ls-p">{L(data.ex.caveat)}</p>
              </section>
            ) : null}

            {data.ex.sources.length ? (
              <section>
                <h3>{tr("Sources", "Sources")}</h3>
                <ul className="ls-sources">
                  {data.ex.sources.map((id) => {
                    const s = catalog.sources[id];
                    return (
                      <li key={id}>
                        {s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}
                        {s.date ? <span className="muted"> · {s.date}</span> : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
          </motion.aside>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
