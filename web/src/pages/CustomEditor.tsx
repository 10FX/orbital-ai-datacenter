// Form for a custom part: a name, then every figure of its group, prefilled with the most
// advanced part of the group (or any other part picked as the starting point).
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { catalog } from "../engine/catalog";
import { newCustomId, saveCustom, type Part } from "../engine/custom";
import { itemName } from "../i18n/domain";
import { tr } from "../i18n/tr";
import Switch from "../ui/Switch";
import type { Category, Item } from "./componentSpecs";
import { editFields, getPath, setPath } from "./customFields";

export type Editing = { cat: Category; item: Item | null } | null;

const BOOK = ["approx", "sources", "notes", "evidence", "provenance"];

/** Rounds away float noise from the % conversion without losing precision the user typed. */
const shown = (v: unknown, scale: number) => (typeof v === "number" ? String(Number((v * scale).toPrecision(10))) : String(v ?? ""));

function Form({ cat, item, onDone, onClose }: { cat: Category; item: Item | null; onDone: (saved: Item) => void; onClose: () => void }) {
  const stock = useMemo(() => cat.items().filter((x) => !x.custom), [cat]);
  const best = useMemo(() => cat.best(stock), [cat, stock]);
  const [baseId, setBaseId] = useState(item ? "" : best.id);
  const base = item ?? stock.find((x) => x.id === baseId) ?? best;
  const fields = useMemo(() => editFields(cat, base), [cat, base]);
  const initial = () => Object.fromEntries(fields.map((fd) => [fd.path, fd.kind === "bool" ? (getPath(base, fd.path) ? "1" : "") : shown(getPath(base, fd.path), fd.scale)]));
  const [name, setName] = useState(item ? item.name : "");
  const [vals, setVals] = useState<Record<string, string>>(initial);
  // A new starting part refills every figure (the name stays).
  useEffect(() => setVals(initial()), [base]); // eslint-disable-line react-hooks/exhaustive-deps

  const bad = fields.filter((fd) => fd.kind === "num" && !Number.isFinite(Number(vals[fd.path])));
  const canSave = name.trim().length > 0 && bad.length === 0;

  const save = () => {
    if (!canSave) return;
    let out: Record<string, unknown> = Object.fromEntries(Object.entries(base).filter(([k]) => !BOOK.includes(k)));
    for (const fd of fields) {
      const raw = vals[fd.path];
      const v = fd.kind === "num" ? Number(raw) / fd.scale : fd.kind === "bool" ? raw === "1" : raw;
      out = setPath(out, fd.path, v);
    }
    out.id = item?.id ?? newCustomId(name);
    out.name = name.trim();
    out.notes = item?.notes ?? tr(`Custom part, started from ${itemName(base)}.`, `Pièce sur mesure, partie de ${itemName(base)}.`);
    onDone(saveCustom(catalog, cat.list, out as Part) as Item);
  };

  return (
    <form className="cform" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="eyebrow">{cat.label()}</div>
      <h2 className="sheet-title">{item ? tr("Edit custom part", "Modifier la pièce sur mesure") : tr("New custom part", "Nouvelle pièce sur mesure")}</h2>
      <label className="cform-name">
        <span>{tr("Name", "Nom")}</span>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("e.g. My 2028 accelerator", "ex. Mon accélérateur 2028")} maxLength={80} />
      </label>
      {!item ? (
        <label className="cform-base">
          <span>{tr("Starting from", "Partir de")}</span>
          <select value={baseId} onChange={(e) => setBaseId(e.target.value)}>
            {stock.map((x) => (
              <option key={x.id} value={x.id}>
                {itemName(x)}{x.id === best.id ? tr(" (most advanced)", " (la plus avancée)") : ""}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <p className="cform-hint">
        {baseId === best.id && !item
          ? tr("Prefilled with the most advanced part of this group. Change any figure.", "Prérempli avec la pièce la plus avancée de ce groupe. Changez n'importe quel chiffre.")
          : tr("Change any figure.", "Changez n'importe quel chiffre.")}
      </p>
      <div className="cform-fields">
        {fields.map((fd) => (
          <label key={fd.path} className={`cform-f ${fd.kind === "text" ? "wide" : ""} ${bad.includes(fd) ? "bad" : ""}`}>
            <span className="cform-l">{fd.label}</span>
            {fd.kind === "select" ? (
              <select value={vals[fd.path]} onChange={(e) => setVals((v) => ({ ...v, [fd.path]: e.target.value }))}>
                {fd.options!.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            ) : fd.kind === "bool" ? (
              <span className="cform-bool">
                <Switch checked={vals[fd.path] === "1"} aria-label={fd.label} onChange={(on) => setVals((v) => ({ ...v, [fd.path]: on ? "1" : "" }))} />
                {vals[fd.path] === "1" ? tr("Yes", "Oui") : tr("No", "Non")}
              </span>
            ) : (
              <span className="cform-in">
                <input
                  inputMode={fd.kind === "num" ? "decimal" : undefined}
                  value={vals[fd.path]}
                  onChange={(e) => setVals((v) => ({ ...v, [fd.path]: fd.kind === "num" ? e.target.value.replace(",", ".") : e.target.value }))}
                />
                {fd.unit ? <i>{fd.unit}</i> : null}
              </span>
            )}
          </label>
        ))}
      </div>
      <div className="cform-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>{tr("Cancel", "Annuler")}</button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={!canSave}>{item ? tr("Save", "Enregistrer") : tr("Add the part", "Ajouter la pièce")}</button>
      </div>
      <p className="cform-foot">{tr("Saved in this browser. The builder and the engine use it like any other part.", "Enregistrée dans ce navigateur. Le constructeur et le moteur l'utilisent comme n'importe quelle pièce.")}</p>
    </form>
  );
}

export default function CustomEditor({ editing, onClose, onSaved }: { editing: Editing; onClose: () => void; onSaved: (cat: Category, item: Item) => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <AnimatePresence>
      {editing ? (
        <motion.div className="sheet-bg" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.aside
            className="sheet"
            role="dialog"
            aria-label={tr("Custom part", "Pièce sur mesure")}
            onClick={(e) => e.stopPropagation()}
            initial={{ x: 40, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 40, opacity: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <button className="icon-btn sheet-x" onClick={onClose} aria-label={tr("Close", "Fermer")}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
            <Form key={`${editing.cat.id}:${editing.item?.id ?? "new"}`} cat={editing.cat} item={editing.item} onClose={onClose} onDone={(it) => onSaved(editing.cat, it)} />
          </motion.aside>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
