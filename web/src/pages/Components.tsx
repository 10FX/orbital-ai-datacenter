import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { catalog } from "../engine/catalog";
import { customVersion, removeCustom, subscribeCustom } from "../engine/custom";
import CustomEditor, { type Editing } from "./CustomEditor";
import AppHeader from "../app/AppHeader";
import { itemName } from "../i18n/domain";
import { noteOf } from "../i18n/notes";
import { tr } from "../i18n/tr";
import HoldButton from "../ui/HoldButton";
import SearchField from "../ui/SearchField";
import Slide from "../ui/Slide";
import { CATEGORIES, GROUPS, SYSTEMS, type Category, type Group, type Item } from "./componentSpecs";
import { heritageOf, MaturityBlock, MaturityTag, SourceList, STATUS_ORDER, statusLabel } from "./Maturity";
import { ProvLegend, ProvSource, ProvTag, valueProvenance } from "./ProvenanceTag";
import type { Evidence } from "../engine/types";
import "../app/app.css";
import "./components.css";
import { BenchLines, COMPONENT_BENCH, benchesFor, gapText } from "../validation/links";

/** Lower case, without accents: "energie" finds "Énergie". */
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

type Open = { cat: Category; item: Item } | null;

/** "≈" on a card value that is estimated or speculative; the sheet names the status of every value. */
function Approx({ cat, item, k }: { cat: Category; item: Item; k: string }) {
  const p = valueProvenance(`${cat.list}.${item.id}`, item, k);
  return p && (p.status === "estimated" || p.status === "speculative") ? <span className="approx" title={tr("Estimated or speculative value: open the part for its source", "Valeur estimée ou spéculative : ouvrez la pièce pour sa source")}>≈</span> : null;
}

function Card({ cat, item, onOpen }: { cat: Category; item: Item; onOpen: () => void }) {
  return (
    <motion.button layout className="ccard" onClick={onOpen} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
      <div className="ccard-top">
        <div className="ccard-name">{itemName(item)}</div>
        {item.custom ? <span className="mtag s-custom"><i aria-hidden />{tr("Custom", "Sur mesure")}</span> : <MaturityTag e={item.evidence} />}
      </div>
      <div className="ccard-head num">
        <Approx cat={cat} item={item} k={cat.headline.key} />
        {cat.headline.show(item)}
        <span className="ccard-head-l">{cat.headline.label()}</span>
      </div>
      <div className="ccard-specs">
        {cat.card.map((fd) => (
          <div key={fd.key}>
            <span className="num">
              <Approx cat={cat} item={item} k={fd.key} />
              {fd.show(item)}
            </span>
            <span className="l">{fd.label()}</span>
          </div>
        ))}
      </div>
      {COMPONENT_BENCH[item.id] ? (
        <div className="ccard-bench">
          {benchesFor(COMPONENT_BENCH[item.id]).map((b) => (
            <span key={b.id} className={`v-${b.verdict}`}>
              {tr("Checked", "Vérifié")} · {b.craft} <b className="num">{gapText(b)}</b>
            </span>
          ))}
        </div>
      ) : null}
    </motion.button>
  );
}

function Sheet({ open, onClose, onEdit, onDelete }: { open: Open; onClose: () => void; onEdit: () => void; onDelete: () => void }) {
  // Provenance of each listed value (null for text and for fields the engine computes).
  const prov = open ? open.cat.fields.map((fd) => valueProvenance(`${open.cat.list}.${open.item.id}`, open.item, fd.key)) : [];
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <AnimatePresence>
      {open ? (
        <motion.div className="sheet-bg" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.aside
            className="sheet"
            role="dialog"
            aria-label={itemName(open.item)}
            onClick={(e) => e.stopPropagation()}
            initial={{ x: 40, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 40, opacity: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <button className="icon-btn sheet-x" onClick={onClose} aria-label={tr("Close", "Fermer")}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
            <div className="eyebrow">{open.cat.label()}</div>
            <h2 className="sheet-title">{itemName(open.item)}</h2>
            <div className="sheet-head num">
              {open.cat.headline.show(open.item)} <span>{open.cat.headline.label()}</span>
            </div>
            {open.item.custom ? (
              <div className="sheet-custom">
                <span className="mtag s-custom"><i aria-hidden />{tr("Custom part", "Pièce sur mesure")}</span>
                <div className="sheet-custom-btns">
                  <button className="btn btn-ghost btn-sm" onClick={onEdit}>{tr("Edit", "Modifier")}</button>
                  <HoldButton className="btn btn-ghost btn-sm danger" onConfirm={onDelete} label={tr("Delete", "Supprimer")} />
                </div>
              </div>
            ) : (
              <MaturityBlock e={open.item.evidence} />
            )}
            {COMPONENT_BENCH[open.item.id] ? (
              <div className="sheet-bench">
                <div className="eyebrow">{tr("Checked against reality", "Comparé à la réalité")}</div>
                <BenchLines ids={COMPONENT_BENCH[open.item.id]} />
              </div>
            ) : null}
            <dl className="sheet-list">
              {open.cat.fields.map((fd, i) => (
                <div key={fd.key}>
                  <dt>{fd.label()}</dt>
                  <dd className="num">
                    {prov[i] ? <ProvTag s={prov[i].status} /> : null}
                    {fd.show(open.item)}
                  </dd>
                  <ProvSource p={prov[i]} />
                </div>
              ))}
              {(open.cat.derived ?? []).map((fd) => (
                <div key={fd.key} className="derived">
                  <dt>{fd.label()}</dt>
                  <dd className="num">{fd.show(open.item)}</dd>
                </div>
              ))}
            </dl>
            {noteOf(open.item) ? <p className="sheet-note">{noteOf(open.item)}</p> : null}
            <ProvLegend ps={prov} custom={!!open.item.custom} sourced={(open.item.sources ?? []).some((s) => catalog.sources[s])} />
            <SourceList ids={open.item.sources} />
          </motion.aside>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export default function Components() {
  const [group, setGroup] = useState<Group | "all">(() => {
    const g = new URLSearchParams(location.search).get("g");
    return GROUPS.some((x) => x.id === g) ? (g as Group) : "all";
  });
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Open>(null);
  const [editing, setEditing] = useState<Editing>(null);
  // Custom parts live in the catalogue lists: re-read them after each save or delete.
  const version = useSyncExternalStore(subscribeCustom, customVersion, customVersion);
  useEffect(() => {
    document.title = tr("Components · Orbital", "Composants · Orbital");
  }, []);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (group === "all") q.delete("g");
    else q.set("g", group);
    const qs = q.toString();
    history.replaceState(null, "", `${location.pathname}${qs ? `?${qs}` : ""}`);
  }, [group]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const cat of CATEGORIES) c[cat.group] = (c[cat.group] ?? 0) + cat.items().length;
    return c;
  }, [version]);
  // A chip picked from deep in the list brings the list back to its start, under the chips.
  const chipsAt = useRef<HTMLDivElement>(null);
  const pick = (g: typeof group) => {
    setGroup(g);
    const y = (chipsAt.current?.getBoundingClientRect().top ?? 0) + window.scrollY - 64;
    if (window.scrollY > y + 1) window.scrollTo({ top: y, behavior: "smooth" });
  };
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const readiness = useMemo(() => {
    const parts = [...CATEGORIES.flatMap((c) => c.items()), ...SYSTEMS().map((x) => x.data)].map((it) => it.evidence).filter((e): e is Evidence => !!e);
    return STATUS_ORDER.map((st) => ({ st, n: parts.filter((e) => e.status === st).length })).filter((x) => x.n > 0);
  }, [version]);
  // Every word typed must be in the part's name, its section or its group.
  const words = plain(query).split(/\s+/).filter(Boolean);
  const hit = (...texts: string[]) => { const t = plain(texts.join(" ")); return words.every((w) => t.includes(w)); };
  const groupName = (id: Group) => GROUPS.find((g) => g.id === id)?.label() ?? "";
  const cats = CATEGORIES.filter((c) => group === "all" || c.group === group)
    .map((cat) => ({ cat, items: words.length ? cat.items().filter((it) => hit(itemName(it), it.name, cat.label(), groupName(cat.group))) : cat.items() }))
    .filter((x) => !words.length || x.items.length);
  const systems = SYSTEMS().filter((s) => (group === "all" || s.group === group) && hit(s.name, groupName(s.group)));
  const search = (v: string) => {
    if (v && !query) pick("all"); // a search covers every group; a chip then narrows it
    setQuery(v);
  };

  return (
    <div className="page comp-page">
      <AppHeader tab="components" />
      <main className="page-in">
        <div className="page-head">
          <h1 className="page-title">{tr("Components", "Composants")}</h1>
          <p className="page-sub">
            {tr(
              `Every part an orbital AI datacenter needs, with its numbers and where they come from. ${total} parts and models, the ones the simulator builds with.`,
              `Toutes les pièces d'un data center d'IA en orbite, avec leurs chiffres et leur provenance. ${total} pièces et modèles, ceux avec lesquels le simulateur construit.`,
            )}
          </p>
          <div className="readiness" aria-label={tr("Readiness of the parts", "Maturité des pièces")}>
            {readiness.map(({ st, n }) => (
              <span key={st} className={`mtag s-${st}`}>
                <i aria-hidden />
                {statusLabel(st)}
                <b className="num">{n}</b>
              </span>
            ))}
            <a className="readiness-link" href="/validation">
              {tr("How the engine compares with real spacecraft", "Le moteur face aux vrais engins")} →
            </a>
          </div>
        </div>
        <div ref={chipsAt} aria-hidden />
        <div className="comp-bar">
        <Slide className="chips" role="group" aria-label={tr("Groups of parts", "Groupes de pièces")}>
          <button aria-pressed={group === "all"} className={`chip ${group === "all" ? "on" : ""}`} onClick={() => pick("all")}>
            {tr("All", "Tout")}
            <span className="n">{total}</span>
          </button>
          {GROUPS.map((g) => (
            <button key={g.id} aria-pressed={group === g.id} className={`chip ${group === g.id ? "on" : ""}`} onClick={() => pick(g.id)}>
              {g.label()}
              <span className="n">{counts[g.id] ?? 0}</span>
            </button>
          ))}
        </Slide>
        <SearchField value={query} onChange={search} label={tr("Find a part", "Chercher une pièce")} />
        </div>

        {!cats.length && !systems.length ? (
          <div className="comp-none">
            <p>{tr(`No part matches “${query}”.`, `Aucune pièce ne correspond à « ${query} ».`)}</p>
            <button className="btn btn-ghost btn-sm" onClick={() => { setQuery(""); pick("all"); }}>{tr("Show every part", "Afficher toutes les pièces")}</button>
          </div>
        ) : null}

        {cats.map(({ cat, items }) => (
          <section key={cat.id} className="comp-sec">
            <h2 className="comp-sec-title comp-sec-row">
              <span>{cat.label()} <span className="n">{items.length}</span></span>
              <button className="comp-add" onClick={() => setEditing({ cat, item: null })} title={tr(`Starts from ${itemName(cat.best(cat.items().filter((x) => !x.custom)))}`, `Part de ${itemName(cat.best(cat.items().filter((x) => !x.custom)))}`)}>
                + {tr("Custom part", "Pièce sur mesure")}
              </button>
            </h2>
            <div className="ccards">
              <AnimatePresence>
                {items.map((it) => (
                  <Card key={it.id} cat={cat} item={it} onOpen={() => setOpen({ cat, item: it })} />
                ))}
              </AnimatePresence>
            </div>
          </section>
        ))}

        {systems.length ? (
          <section className="comp-sec">
            <h2 className="comp-sec-title">{tr("Systems sized per kW", "Systèmes dimensionnés au kW")}</h2>
            <div className="ccards">
              {systems.map((s) => (
                <div key={s.id} className="ccard static">
                  <div className="ccard-top">
                    <div className="ccard-name">{s.name}</div>
                    <MaturityTag e={s.data.evidence} />
                  </div>
                  <dl className="sys-list">
                    {s.fields.map((fd) => {
                      const p = valueProvenance(s.id, s.data, fd.key);
                      return (
                        <div key={fd.key}>
                          <dt>{fd.label()}</dt>
                          <dd className="num">
                            {p ? <ProvTag s={p.status} /> : null}
                            {fd.show(s.data)}
                          </dd>
                          <ProvSource p={p} />
                        </div>
                      );
                    })}
                  </dl>
                  {s.data.evidence ? <p className="sys-heritage">{heritageOf(s.data.evidence)}</p> : null}
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </main>
      <Sheet
        open={open}
        onClose={() => setOpen(null)}
        onEdit={() => { if (open) { setEditing({ cat: open.cat, item: open.item }); setOpen(null); } }}
        onDelete={() => { if (open) { removeCustom(catalog, open.cat.list, open.item.id); setOpen(null); } }}
      />
      <CustomEditor editing={editing} onClose={() => setEditing(null)} onSaved={(cat, item) => { setEditing(null); setOpen({ cat, item }); }} />
    </div>
  );
}
