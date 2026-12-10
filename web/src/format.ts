// Number formatting follows the page language (set by the i18n provider).
let locale: "en" | "fr" = "en";
export const setNumberLocale = (l: "en" | "fr") => {
  locale = l;
};
export const getNumberLocale = () => locale;

export const fmt = (x: number | null | undefined, digits = 1): string => {
  if (x === null || x === undefined || !Number.isFinite(x)) return "—";
  return x.toLocaleString(locale === "fr" ? "fr-FR" : "en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
};
const fixed = (x: number, digits: number) => x.toLocaleString(locale === "fr" ? "fr-FR" : "en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });

/** 1234567 -> "1.23 M" (French: "1,23 M", billions as "Md") */
export const si = (x: number | null | undefined, digits = 2): string => {
  if (x === null || x === undefined || !Number.isFinite(x)) return "—";
  const a = Math.abs(x);
  if (a >= 1e12) return `${fixed(x / 1e12, digits)} T`;
  if (a >= 1e9) return `${fixed(x / 1e9, digits)} ${locale === "fr" ? "Md" : "B"}`;
  if (a >= 1e6) return `${fixed(x / 1e6, digits)} M`;
  if (a >= 1e3) return `${fixed(x / 1e3, digits)} k`;
  return fixed(x, digits);
};

/** Billions of dollars: "$5.7 B" / "5,7 Md$". */
export const busd = (b: number, digits = 1) => (locale === "fr" ? `${fmt(b, digits)} Md$` : `$${fmt(b, digits)} B`);
export const usd = (x: number) => (locale === "fr" ? `${si(x)}$` : `$${si(x)}`);
export const power = (kw: number) => (kw >= 1000 ? `${fmt(kw / 1000, 2)} MW` : `${fmt(kw, 0)} kW`);
export const mass = (kg: number) => (kg >= 100000 ? `${fmt(kg / 1000, 0)} t` : kg >= 1000 ? `${fmt(kg / 1000, 2)} t` : `${fmt(kg, 0)} kg`);

export function ratioColor(ratio: number, soft = false): string {
  if (ratio > 1) return soft ? "var(--warn)" : "var(--bad)";
  if (ratio > 0.8) return "var(--warn)";
  return "var(--ok)";
}

export const COMPONENT_COLORS: Record<string, string> = {
  compute: "#8ab4ff",
  host: "#6b8fd6",
  shielding: "#7a7a85",
  solar: "#4c6fff",
  radiators: "#e8e8ee",
  thermal_loop: "#5fd4d0",
  battery: "#4ade9b",
  pmad: "#9b8cff",
  isl: "#ff7eb6",
  downlink: "#ffb3d4",
  adcs: "#c9a7ff",
  avionics: "#b0b0bb",
  propulsion: "#f5c451",
  propellant: "#ff9f5a",
  structure: "#45454f",
};

export const COMPONENT_LABELS: Record<string, string> = {
  compute: "Compute (GPUs)",
  host: "Hosts (CPUs, switches)",
  shielding: "Radiation shielding",
  solar: "Solar wings",
  radiators: "Radiators",
  thermal_loop: "Thermal loop",
  battery: "Battery",
  pmad: "Power conditioning (PMAD)",
  isl: "Laser terminals",
  downlink: "Ground link",
  adcs: "Attitude control",
  avionics: "Avionics",
  propulsion: "Thrusters + tanks",
  propellant: "Propellant",
  structure: "Structure, harness",
};

const SUP: Record<string, string> = { "-": "⁻", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
/** Scientific notation for big counts: 9.3×10²⁶. */
export const sci = (x: number, digits = 1): string => {
  if (!Number.isFinite(x) || x === 0) return fmt(x, digits);
  const e = Math.floor(Math.log10(Math.abs(x)));
  return `${fmt(x / 10 ** e, digits)}×10${String(e).split("").map((c) => SUP[c] ?? c).join("")}`;
};
