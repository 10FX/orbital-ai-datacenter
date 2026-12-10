// Readiness of a part: has it flown, its TRL, and what proves it. Shown on the
// Components cards and in their detail sheet.
import { catalog } from "../engine/catalog";
import type { Evidence } from "../engine/types";
import { isFr, tr } from "../i18n/tr";

export const STATUS_ORDER: Evidence["status"][] = ["flown", "qualified", "announced", "ground", "concept"];

export function statusLabel(s: Evidence["status"]): string {
  switch (s) {
    case "flown": return tr("Flown", "A volé");
    case "qualified": return tr("Qualified", "Qualifié");
    case "announced": return tr("Announced", "Annoncé");
    case "ground": return tr("Ground only", "Au sol");
    case "concept": return tr("Concept", "Concept");
  }
}

export const heritageOf = (e: Evidence) => (isFr() ? e.heritage_fr : e.heritage);

/** Small pill: coloured dot, status, TRL. */
export function MaturityTag({ e, trl = true }: { e?: Evidence; trl?: boolean }) {
  if (!e) return null;
  return (
    <span className={`mtag s-${e.status}`} title={`TRL ${e.trl}/9`}>
      <i aria-hidden />
      {statusLabel(e.status)}
      {trl ? <b className="num">TRL {e.trl}</b> : null}
    </span>
  );
}

/** The readiness block of the detail sheet: TRL scale, status and what proves it. */
export function MaturityBlock({ e }: { e?: Evidence }) {
  if (!e) return null;
  return (
    <section className="mblock">
      <div className="eyebrow">{tr("Readiness", "Maturité")}</div>
      <div className="mblock-head">
        <span className="num mblock-trl">TRL {e.trl}</span>
        <MaturityTag e={e} trl={false} />
      </div>
      <div className={`mscale s-${e.status}`} role="img" aria-label={`TRL ${e.trl} / 9`}>
        {Array.from({ length: 9 }, (_, i) => <span key={i} className={i < e.trl ? "on" : ""} />)}
      </div>
      <div className="mscale-l">
        <span>{tr("Idea", "Idée")}</span>
        <span>{tr("Lab", "Labo")}</span>
        <span>{tr("Proven in orbit", "Éprouvé en orbite")}</span>
      </div>
      <p className="mblock-text">{heritageOf(e)}</p>
    </section>
  );
}

export function SourceList({ ids }: { ids?: string[] }) {
  const list = (ids ?? []).filter((s) => catalog.sources[s]);
  if (!list.length) return null;
  return (
    <div className="sheet-sources">
      <div className="eyebrow">{tr("Sources", "Sources")}</div>
      <ul>
        {list.map((s) => {
          const src = catalog.sources[s];
          const date = src.date?.replace("checked", tr("checked", "vérifié"));
          return (
            <li key={s}>
              {src.url ? <a href={src.url} target="_blank" rel="noreferrer">{src.title}</a> : src.title}
              {date ? <span className="src-date"> · {date}</span> : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
