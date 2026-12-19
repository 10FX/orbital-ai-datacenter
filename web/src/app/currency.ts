// Money on the Results page: the catalogue and both engines stay in US dollars; the French page
// shows euros at one dated reference rate (not a live rate: the figures must not move by themselves).
import { getLang } from "../i18n";
import { fmt } from "../format";

export const EUR_RATE = {
  /** US dollars for one euro. */
  usd_per_eur: 1.0704,
  date: "2026-12-18",
  source: "ECB euro foreign exchange reference rate",
  url: "https://euro-rates.info/en/home/EUR/2026-12-18",
};

/** Euros on the French page, dollars elsewhere. */
export const inEuros = () => getLang() === "fr";
/** A USD amount in the page currency. */
export const toLocal = (usd: number) => (inEuros() ? usd / EUR_RATE.usd_per_eur : usd);
/** A page-currency amount in USD. */
export const fromLocal = (x: number) => (inEuros() ? x * EUR_RATE.usd_per_eur : x);

/** "26,2 Md€" / "$26.2 B", "540 M€" / "$540 M". */
export function money(usd: number | null | undefined): string {
  if (usd === null || usd === undefined || !Number.isFinite(usd)) return "—";
  const x = toLocal(usd);
  const a = Math.abs(x);
  const [v, u] = a >= 1e9 ? [x / 1e9, inEuros() ? "Md" : "B"] : a >= 1e6 ? [x / 1e6, "M"] : a >= 1e3 ? [x / 1e3, "k"] : [x, ""];
  const d = Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2;
  return inEuros() ? `${fmt(v, d)} ${u}€` : `$${fmt(v, d)} ${u}`.trim();
}

/** Price per unit with two decimals: "4,42 €" / "$4.73". */
export const price = (usd: number) => (inEuros() ? `${fmt(toLocal(usd), 2)} €` : `$${fmt(usd, 2)}`);
