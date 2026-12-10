import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import AppHeader from "../app/AppHeader";
import { catalog } from "../engine/catalog";
import { itemName } from "../i18n/domain";
import { noteOf } from "../i18n/notes";
import { tr } from "../i18n/tr";
import { CATEGORIES, GROUPS, SYSTEMS, type Category, type Group, type Item } from "./componentSpecs";
import "../app/app.css";
import "./components.css";

type Open = { cat: Category; item: Item } | null;

function Approx({ on }: { on: boolean }) {
  return on ? <span className="approx" title={tr("Estimate", "Estimation")}>≈</span> : null;
}

function Card({ cat, item, onOpen }: { cat: Category; item: Item; onOpen: () => void }) {
  const ax = new Set(item.approx ?? []);
  const tag = item.availability === "captive" ? tr("Maker only", "Réservé au fabricant") : (item.year as number) && (item.year as number) < 2025 ? tr("Has flown", "A volé") : null;
  return (
    <motion.button layout className="ccard" onClick={onOpen} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
      <div className="ccard-top">
        <div className="ccard-name">{itemName(item)}</div>
        {tag ? <span className="ccard-tag">{tag}</span> : null}
      </div>
      <div className="ccard-head num">
        <Approx on={ax.has(cat.headline.key)} />
        {cat.headline.show(item)}
        <span className="ccard-head-l">{cat.headline.label()}</span>
      </div>
      <div className="ccard-specs">
        {cat.card.map((fd) => (
          <div key={fd.key}>
            <span className="num">
              <Approx on={ax.has(fd.key)} />
              {fd.show(item)}
            </span>
            <span className="l">{fd.label()}</span>
          </div>
        ))}
      </div>
    </motion.button>
  );
}

function Sheet({ open, onClose }: { open: Open; onClose: () => void }) {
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
            <dl className="sheet-list">
              {open.cat.fields.map((fd) => (
                <div key={fd.key}>
                  <dt>{fd.label()}</dt>
                  <dd className="num">
                    <Approx on={(open.item.approx ?? []).includes(fd.key)} />
                    {fd.show(open.item)}
                  </dd>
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
            {(open.item.approx ?? []).length ? (
              <p className="sheet-approx">
                <span className="approx">≈</span> {tr("Estimated, not published by the maker.", "Estimation, non publiée par le fabricant.")}
              </p>
            ) : null}
            {(open.item.sources ?? []).length ? (
              <div className="sheet-sources">
                <div className="eyebrow">{tr("Sources", "Sources")}</div>
                <ul>
                  {(open.item.sources ?? []).map((s) => {
                    const src = catalog.sources[s];
                    if (!src) return null;
                    return <li key={s}>{src.url ? <a href={src.url} target="_blank" rel="noreferrer">{src.title}</a> : src.title}</li>;
                  })}
                </ul>
              </div>
            ) : null}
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
  const [open, setOpen] = useState<Open>(null);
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
  }, []);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const cats = CATEGORIES.filter((c) => group === "all" || c.group === group);
  const systems = SYSTEMS().filter((s) => group === "all" || s.group === group);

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
        </div>
        <div className="chips" role="tablist">
          <button className={`chip ${group === "all" ? "on" : ""}`} onClick={() => setGroup("all")}>
            {tr("All", "Tout")}
            <span className="n">{total}</span>
          </button>
          {GROUPS.map((g) => (
            <button key={g.id} className={`chip ${group === g.id ? "on" : ""}`} onClick={() => setGroup(g.id)}>
              {g.label()}
              <span className="n">{counts[g.id] ?? 0}</span>
            </button>
          ))}
        </div>

        {cats.map((cat) => (
          <section key={cat.id} className="comp-sec">
            <h2 className="comp-sec-title">
              {cat.label()} <span className="n">{cat.items().length}</span>
            </h2>
            <div className="ccards">
              <AnimatePresence>
                {cat.items().map((it) => (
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
                  <div className="ccard-name">{s.name}</div>
                  <dl className="sys-list">
                    {s.fields.map((fd) => (
                      <div key={fd.key}>
                        <dt>{fd.label()}</dt>
                        <dd className="num">{fd.show(s.data)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </main>
      <Sheet open={open} onClose={() => setOpen(null)} />
    </div>
  );
}
