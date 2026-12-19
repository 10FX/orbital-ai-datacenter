// Provenance of each value on the Components page: a dot and a word before the value
// (measured, announced, extrapolated, estimated, speculative), and the source, date and
// note under it when the catalogue gives them. The rule is in data/catalog.json.
import { catalog } from "../engine/catalog";
import { provenance, type Provenance } from "../engine/provenance";
import type { ProvenanceStatus } from "../engine/types";
import { provenanceNote } from "../i18n/provenanceNotes";
import { isFr, tr } from "../i18n/tr";

const rules = () => catalog.rules.provenance;

export const provLabel = (s: ProvenanceStatus) => (isFr() ? rules().statuses[s].fr : rules().statuses[s].en);
export const provAbout = (s: ProvenanceStatus) => (isFr() ? rules().statuses[s].about_fr : rules().statuses[s].about);

const isNum = (x: unknown): boolean => typeof x === "number" || (Array.isArray(x) && x.length > 0 && x.every(isNum));

/** Provenance of `key` on a part or block at `base` ("gpus.rubin", "thermal_loop"), or null when it is not a catalogue value. */
export function valueProvenance(base: string, data: Record<string, unknown>, key: string): Provenance | null {
  if (!isNum(data[key]) || rules().skip.includes(key)) return null;
  return provenance(catalog, `${base}.${key}`);
}

export function ProvTag({ s }: { s: ProvenanceStatus }) {
  return (
    <span className={`ptag p-${s}`}>
      <i aria-hidden />
      {provLabel(s)}
    </span>
  );
}

/** A source's title up to its first parenthesis or colon: the full title is in the sheet's source list. */
const shortTitle = (t: string) => t.split(/ \(|: /)[0];

/** Source, date and note of a value with its own provenance entry, as a full-width line under it. */
export function ProvSource({ p }: { p: Provenance | null }) {
  if (!p || p.reason !== "explicit") return null;
  // The project's own estimate is not a publication: name it plainly, in the reader's language.
  const own = p.source === "estimate";
  const src = p.source && !own ? catalog.sources[p.source] : undefined;
  const note = provenanceNote(p.note);
  if (!src && !own && !p.date && !note) return null;
  const date = p.date ? (p.checked ? `${tr("checked", "vérifié")} ${p.date}` : p.date) : null;
  return (
    <dd className="prov-src">
      {own ? tr("Our estimate", "Notre estimation") : src ? (src.url ? <a href={src.url} target="_blank" rel="noreferrer">{shortTitle(src.title)}</a> : shortTitle(src.title)) : null}
      {date ? <span className="src-date">{src || own ? " · " : ""}{date}</span> : null}
      {note ? <span className="prov-note">{src || own || date ? ". " : ""}{note}</span> : null}
    </dd>
  );
}

/** What each status present in a sheet means, in words. */
export function ProvLegend({ ps, custom, sourced }: { ps: (Provenance | null)[]; custom?: boolean; sourced: boolean }) {
  const got = ps.filter((p): p is Provenance => !!p);
  if (!got.length) return null;
  const present = rules().order.filter((s) => got.some((p) => p.status === s));
  const inherited = sourced && got.some((p) => p.reason !== "explicit");
  return (
    <section className="prov-legend">
      <div className="eyebrow">{tr("Where the values come from", "D'où viennent les valeurs")}</div>
      <ul>
        {present.map((s) => (
          <li key={s}>
            <ProvTag s={s} />
            <span>{provAbout(s)}</span>
          </li>
        ))}
      </ul>
      {custom ? (
        <p>{tr("Custom part: its values are yours, so they count as estimates.", "Pièce sur mesure : ses valeurs sont les vôtres, elles comptent donc comme des estimations.")}</p>
      ) : inherited ? (
        <p>{tr("A value without a source line rests on the part's sources below.", "Une valeur sans ligne de source s'appuie sur les sources de la pièce ci-dessous.")}</p>
      ) : null}
    </section>
  );
}
