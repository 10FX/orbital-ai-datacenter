// What a group looks like at a given age in orbit, from its life simulation (Test in orbit):
// how much compute it still delivers, which limits it has passed, whether it is still up.
import { catalog } from "../engine/catalog";
import type { Scenario } from "../engine/types";
import { simulateLife, type LifeEvent, type LifeEventId, type LifeRun } from "../mission/simulate";

export const YEAR_S = 365.25 * 86400;

export const lifeOf = (sc: Scenario): LifeRun => simulateLife(sc.satellite, catalog);

/** Last simulated age (1.5x the design life, or re-entry), in years. */
export const spanYears = (l: LifeRun) => l.samples[l.samples.length - 1]?.years ?? l.lifetime_years;

export interface GroupState {
  years: number;
  /** Compute delivered over an orbit, share of full. */
  compute: number;
  alive: boolean;
  passed: LifeEvent[];
  next: LifeEvent | null;
  /** Share of each limit used. */
  use: LifeRun["samples"][number]["use"];
}

export function stateAt(l: LifeRun, years: number): GroupState {
  const S = l.samples;
  let i = 0;
  while (i + 1 < S.length && S[i + 1].years <= years) i++;
  const a = S[i], b = S[Math.min(S.length - 1, i + 1)];
  const k = b.years > a.years ? Math.min(1, Math.max(0, (years - a.years) / (b.years - a.years))) : 0;
  const lerp = (x: number, y: number) => (Number.isFinite(x) && Number.isFinite(y) ? x + (y - x) * k : x);
  const use = { power: lerp(a.use.power, b.use.power), battery: lerp(a.use.battery, b.use.battery), dose: lerp(a.use.dose, b.use.dose), propellant: lerp(a.use.propellant, b.use.propellant), debris: lerp(a.use.debris, b.use.debris), gpus: lerp(a.use.gpus, b.use.gpus) };
  const passed = l.events.filter((e) => e.years <= years);
  const reentered = passed.some((e) => e.id === "reentry");
  return { years, compute: reentered ? 0 : lerp(a.compute, b.compute), alive: !reentered, passed, next: l.events.find((e) => e.years > years) ?? null, use };
}

/** Each life event: title and what it means, EN then FR. */
export const EVENT: Record<LifeEventId, [string, string, string, string]> = {
  compute: ["Compute starts to drop", "Le calcul commence à baisser", "The arrays or the battery no longer carry full compute through every orbit.", "Les panneaux ou la batterie ne tiennent plus le calcul complet sur toute l'orbite."],
  gpus: ["Too many GPUs dead", "Trop de GPU morts", "Fewer than three in four GPU slots still compute: wear, dose and latch-up have outrun the spares.", "Moins de trois emplacements de GPU sur quatre calculent encore : l'usure, la dose et le latch-up ont dépassé les réserves."],
  power: ["Arrays fall short", "Panneaux insuffisants", "Radiation-aged cells no longer feed the load and recharge the battery.", "Les cellules usées par les radiations ne couvrent plus les charges et la recharge."],
  battery: ["Battery too small for the eclipse", "Batterie trop petite pour l'éclipse", "Cycling has worn the pack below what one eclipse and the safe-mode reserve need.", "Les cycles ont usé la batterie sous le besoin d'une éclipse et de la réserve de survie."],
  dose: ["Dose limit reached", "Limite de dose atteinte", "Total dose, with the ×2 design margin, reaches what commercial HBM tolerates.", "La dose cumulée, avec la marge ×2, atteint ce que tolère la HBM commerciale."],
  propellant: ["Propellant runs out", "Plus d'ergol", "From here drag pulls the satellite down.", "À partir d'ici, la traînée fait redescendre le satellite."],
  debris: ["Debris budget used", "Budget débris épuisé", "Expected impacts of debris of 1 cm and more pass what the design rule allows over the lifetime.", "Les impacts attendus de débris de 1 cm et plus dépassent ce que la règle de conception permet sur la vie."],
  reentry: ["Re-entry", "Rentrée atmosphérique", "No thrusters: drag brings it down to ~200 km, then it burns up within days.", "Sans propulseur, la traînée le fait descendre vers 200 km, puis il brûle en quelques jours."],
};
