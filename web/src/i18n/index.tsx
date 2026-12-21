// Tiny i18n: one typed dictionary per language. Switching language remounts the page
// (the scenario lives in the URL, so nothing is lost), which lets every module read
// the current dictionary directly, including the 3D views inside the R3F canvas.
import { Fragment, type ReactNode } from "react";
import en, { type Dict } from "./en";
import fr from "./fr";
import { setNumberLocale } from "../format";
import Slide, { useCarried } from "../ui/Slide";

export type Lang = "en" | "fr";
const dicts: Record<Lang, Dict> = { en, fr };

function detect(): Lang {
  try {
    const q = new URLSearchParams(window.location.search).get("lang");
    if (q === "en" || q === "fr") return q;
    const saved = localStorage.getItem("lang");
    if (saved === "en" || saved === "fr") return saved;
  } catch {
    /* storage may be blocked */
  }
  return navigator.language?.toLowerCase().startsWith("fr") ? "fr" : "en";
}

let lang: Lang = detect();
/** The current dictionary. Read it at render time. */
export let t: Dict = dicts[lang];
setNumberLocale(lang);
if (typeof document !== "undefined") document.documentElement.lang = lang;

const listeners = new Set<(l: Lang) => void>();
export const getLang = () => lang;
export function setLang(l: Lang) {
  lang = l;
  t = dicts[l];
  setNumberLocale(l);
  document.documentElement.lang = l;
  try {
    localStorage.setItem("lang", l);
  } catch {
    /* ignore */
  }
  const q = new URLSearchParams(window.location.search);
  if (q.has("lang")) {
    q.set("lang", l);
    history.replaceState(null, "", `${window.location.pathname}?${q}${window.location.hash}`);
  }
  listeners.forEach((f) => f(l));
}
export function onLangChange(f: (l: Lang) => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

/** Renders **bold** spans in dictionary strings. */
export function rich(s: string): ReactNode {
  return s.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : <Fragment key={i}>{part}</Fragment>));
}

/** EN / FR toggle. */
export function LangSwitch() {
  // Changing language remounts the page: the pill starts from the language just left.
  const shown = useCarried("lang", lang);
  return (
    <Slide className="lang" role="group" aria-label={t.common.switchLang}>
      {(["en", "fr"] as const).map((l) => (
        <button key={l} className={shown === l ? "on" : ""} onClick={() => lang !== l && setLang(l)} aria-pressed={lang === l} lang={l}>
          {l.toUpperCase()}
        </button>
      ))}
    </Slide>
  );
}
