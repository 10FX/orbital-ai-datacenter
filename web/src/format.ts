export const fmt = (x: number | null | undefined, digits = 1): string => {
  if (x === null || x === undefined || !Number.isFinite(x)) return "—";
  return x.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
};

/** 1234567 -> "1.23 M" */
export const si = (x: number | null | undefined, digits = 2): string => {
  if (x === null || x === undefined || !Number.isFinite(x)) return "—";
  const a = Math.abs(x);
  if (a >= 1e12) return `${(x / 1e12).toFixed(digits)} T`;
  if (a >= 1e9) return `${(x / 1e9).toFixed(digits)} B`;
  if (a >= 1e6) return `${(x / 1e6).toFixed(digits)} M`;
  if (a >= 1e3) return `${(x / 1e3).toFixed(digits)} k`;
  return x.toFixed(digits);
};

export const usd = (x: number) => `$${si(x)}`;
export const power = (kw: number) => (kw >= 1000 ? `${fmt(kw / 1000, 2)} MW` : `${fmt(kw, 0)} kW`);
export const mass = (kg: number) => (kg >= 1000 ? `${fmt(kg / 1000, 2)} t` : `${fmt(kg, 0)} kg`);

export function ratioColor(ratio: number, soft = false): string {
  if (ratio > 1) return soft ? "var(--warn)" : "var(--bad)";
  if (ratio > 0.8) return "var(--warn)";
  return "var(--ok)";
}

export const COMPONENT_COLORS: Record<string, string> = {
  compute: "#7c5cff",
  shielding: "#9aa4b2",
  solar: "#2f6fed",
  radiators: "#dfe7f3",
  thermal_loop: "#41c7c7",
  battery: "#3ecf8e",
  isl: "#ff5d8f",
  propulsion: "#ffb547",
  propellant: "#ff8a3d",
  structure: "#8892a6",
};

export const COMPONENT_LABELS: Record<string, string> = {
  compute: "Compute (GPU racks)",
  shielding: "Radiation shielding",
  solar: "Solar wings",
  radiators: "Radiators",
  thermal_loop: "Thermal loop",
  battery: "Battery",
  isl: "Laser terminals",
  propulsion: "Thrusters + tanks",
  propellant: "Propellant",
  structure: "Structure, ADCS, harness",
};
