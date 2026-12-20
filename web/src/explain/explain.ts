// What every limit means and how it is computed, with this design's own numbers: shown when a
// limit is clicked (Satellites and Orbit tabs). Text in English and French; the numbers come from
// the same engine results the panels show, so a step here always matches the bar it explains.
import { stationModeHz, stationTruss } from "../engine/station";
import { catalog } from "../engine/catalog";
import type { ScenarioResult } from "../engine/scenario";
import { hiddenWidth, pipelinePlan, trainPflopsPerGpu } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { debrisFlux, lethalDebrisCm } from "../engine/orbit";
import type { Assembly, AssemblyResult, Check } from "../assembly/model";
import { fmt } from "../format";
import { tr } from "../i18n/tr";

export type Txt = [string, string];
export interface Step { label: Txt; value: string }
export interface Range { low: number; mid: number; high: number; unit: string; note: Txt }
export interface Explanation {
  /** What the limit is, in plain words. */
  what: Txt;
  /** Why physics or practice sets it. */
  why: Txt;
  /** The formula, one line per relation (plain text, Unicode maths). */
  formula: string[];
  /** The computation with this design's numbers, in order. */
  steps: Step[];
  /** How to push the limit back. */
  levers: Txt;
  /** Low / median / high of the value when its inputs are uncertain (median = what the engine uses). */
  range?: Range;
  /** What the model leaves out. */
  caveat?: Txt;
  /** Catalogue source ids. */
  sources: string[];
}

const T = (en: string, fr: string): Txt => [en, fr];
const S = (en: string, fr: string, value: string): Step => ({ label: [en, fr], value });
const n = (x: number, d = 1) => fmt(x, d);
const find = <X extends { id: string }>(xs: X[], id: string): X => xs.find((x) => x.id === id) ?? xs[0];
const sourcesOf = (...ids: (string[] | string | undefined)[]) =>
  [...new Set(ids.flat().filter((x): x is string => !!x && x !== "estimate" && !!catalog.sources[x]))];

/** Explanation of one engine limit (Satellites tab, Orbit tab). */
export function explainLimit(id: string, sc: Scenario, r: ScenarioResult): Explanation | null {
  const s = sc.satellite;
  const sat = r.sat;
  const cat = catalog;
  const gpu = find(cat.gpus, s.gpu);
  const solar = find(cat.solar, s.solar);
  const rad = find(cat.radiators, s.radiator);
  const launcher = find(cat.launchers, s.launcher);
  const isl = find(cat.isl_terminals, s.isl);
  const wl = find(cat.models, sc.workload);
  const L = cat.limits;
  const lim = r.limits.find((l) => l.id === id);

  switch (id) {
    case "launch_mass": {
      const m = sat.mass_kg;
      return {
        what: T("The whole satellite, fuelled, against what the launcher can put in low orbit.", "Le satellite entier, ergols compris, face à ce que le lanceur peut mettre en orbite basse."),
        why: T("A satellite launched in one piece cannot weigh more than the launcher lifts. Past it, it must be built in orbit from several launches.", "Un satellite lancé d'un seul tenant ne peut pas peser plus que ce que le lanceur soulève. Au-delà, il faut l'assembler en orbite en plusieurs lancements."),
        formula: ["mass = Σ parts × (1 + structure share) + propellant", "propellant = dry × (e^(Δv / (Isp·g₀)) − 1)", "ratio = mass / launcher payload"],
        steps: [
          S("GPUs, hosts and shielding", "GPU, hôtes et blindage", `${n((m.compute + m.host + m.shielding) / 1000, 2)} t`),
          S("Solar wings", "Ailes solaires", `${n(m.solar / 1000, 2)} t (${n(sat.power.array_bol_kw, 0)} kW at ${n(solar.w_per_kg, 0)} W/kg)`),
          S("Radiators and cooling loop", "Radiateurs et boucle", `${n((m.radiators + m.thermal_loop) / 1000, 2)} t (${n(sat.area_m2.radiators, 0)} m² × ${n(rad.kg_per_m2, 1)} kg/m²)`),
          S("Battery, power electronics, avionics, attitude, lasers", "Batterie, électronique de puissance, avionique, attitude, lasers", `${n((m.battery + m.pmad + m.avionics + m.adcs + m.isl + m.downlink) / 1000, 2)} t`),
          S("Structure", "Structure", `${n(m.structure / 1000, 2)} t (${n(cat.structure.factor_on_rest * 100, 0)} % of the rest)`),
          S("Thrusters, tanks and propellant", "Propulseurs, réservoirs et ergol", `${n((m.propulsion + m.propellant) / 1000, 2)} t (Δv ${n(sat.propulsion.dv_total_m_s, 0)} m/s)`),
          S("Total", "Total", `${n(m.total / 1000, 2)} t = ${n(sat.kpi.kg_per_kw, 1)} kg per kW of compute`),
          S(`Payload of ${launcher.name}`, `Charge utile de ${launcher.name}`, `${n(launcher.payload_t, 0)} t`),
        ],
        levers: T("Fewer GPUs per satellite, a bigger launcher, lighter radiators (hotter, if the chips allow), or assemble it in orbit.", "Moins de GPU par satellite, un plus gros lanceur, des radiateurs plus légers (plus chauds si les puces le supportent), ou l'assembler en orbite."),
        caveat: T("Structure is a flat share of the rest, not a load analysis.", "La structure est une part fixe du reste, pas un calcul de charges."),
        sources: sourcesOf(launcher.sources, solar.sources, rad.sources, gpu.sources),
      };
    }
    case "launch_volume":
      return {
        what: T("Stowed volume of the satellite against the usable volume of the fairing.", "Volume replié du satellite face au volume utile de la coiffe."),
        why: T("Parts never pack perfectly: wings roll up, racks and tanks leave gaps.", "Les pièces ne se rangent jamais parfaitement : les ailes s'enroulent, baies et réservoirs laissent des vides."),
        formula: ["raw volume = Σ parts", `stowed = raw / fill factor (${n(cat.structure.stowed_fill_factor, 2)})`, "ratio = stowed / fairing volume"],
        steps: [
          S("Raw volume of the parts", "Volume brut des pièces", `${n(sat.volume_l.raw / 1000, 1)} m³`),
          S("Of which compute racks", "Dont baies de calcul", `${n((sat.volume_l.compute + sat.volume_l.host) / 1000, 1)} m³`),
          S("Of which rolled-up wings", "Dont ailes enroulées", `${n(sat.volume_l.solar / 1000, 1)} m³`),
          S("Stowed", "Replié", `${n(sat.volume_l.packed / 1000, 1)} m³ (${n(sat.kpi.l_per_kw, 0)} L/kW)`),
          S(`Fairing of ${launcher.name}`, `Coiffe de ${launcher.name}`, `${n(launcher.usable_volume_m3, 0)} m³`),
        ],
        levers: T("A bigger fairing, denser racks, or assembling in orbit. At ~40 kg/kW mass usually binds first.", "Une plus grande coiffe, des baies plus denses, ou l'assemblage en orbite. À ~40 kg/kW, la masse limite en général avant."),
        sources: sourcesOf(launcher.sources, gpu.sources),
      };
    case "solar_wing_stiffness":
    case "radiator_stiffness": {
      const solarWing = id === "solar_wing_stiffness";
      const len = solarWing ? sat.geometry.wing_length_m : sat.geometry.rad_length_m;
      const hz = solarWing ? sat.geometry.wing_mode_hz : sat.geometry.rad_mode_hz;
      return {
        what: solarWing
          ? T("How fast each solar wing sways back after a push (its first bending frequency).", "La vitesse à laquelle chaque aile solaire oscille après une poussée (sa première fréquence de flexion).")
          : T("Same, for each deployable radiator wing.", "Pareil, pour chaque aile de radiateurs déployable."),
        why: T("A very soft wing sways for minutes after every thruster pulse or attitude move: the controller fights it and can go unstable. The ISS wings, the softest large wings ever flown, sit at 0.06 Hz: that is the floor here. A growing satellite adds wings (up to 8, like the ISS) to keep them short.", "Une aile trop souple oscille des minutes après chaque impulsion ou manœuvre : le contrôle d'attitude lutte contre elle et peut devenir instable. Les ailes de l'ISS, les plus souples jamais pilotées, sont à 0,06 Hz : c'est le plancher retenu. Un satellite qui grandit ajoute des ailes (jusqu'à 8, comme l'ISS) pour les garder courtes."),
        formula: ["wing length L = √(area per wing × aspect ratio)", `f = f_ref × (L_ref / L)^${n(solar.mode_length_exponent ?? 2, 1)}   (ROSA in flight: ${n(solar.ref_first_mode_hz, 2)} Hz at ${n(solar.ref_wing_length_m, 1)} m; ISS wing check: 0.060 Hz measured)`, `ratio = ${n(L.min_first_mode_hz, 2)} Hz / f`],
        steps: [
          S("Area to deploy", "Surface à déployer", solarWing ? `${n(sat.area_m2.solar, 0)} m² of solar wings` : `${n(sat.area_m2.radiators, 0)} m² of radiators`),
          S("Wings", "Ailes", `${s.solar_wings}`),
          S("Length of each wing", "Longueur de chaque aile", `${n(len, 1)} m`),
          S("First mode", "Premier mode", `${n(hz, 4)} Hz`),
          S("Floor", "Plancher", `${n(L.min_first_mode_hz, 3)} Hz`),
        ],
        levers: T("More, shorter wings (stiffness grows as 1/L: twice the wings, ~1.4× stiffer), stiffer booms, higher-efficiency cells, or assembling a truss with many short wings.", "Plus d'ailes, plus courtes (la rigidité suit 1/L : deux fois plus d'ailes, ~1,4× plus rigide), des mâts plus rigides, des cellules plus efficaces, ou un assemblage sur poutre avec beaucoup d'ailes courtes."),
        caveat: T("Scaled from the ISS iROSA wings, not a finite-element model.", "Extrapolé des ailes iROSA de l'ISS, pas un modèle par éléments finis."),
        sources: sourcesOf(solar.sources, "nasa_irosa", "americaspace_irosa"),
      };
    }
    case "solar_wing_count":
      return {
        what: T("Solar wings on one satellite (on each module of an assembled satellite), against the most ever flown on one spacecraft.", "Ailes solaires sur un satellite (sur chaque module d'un satellite assemblé), face au maximum jamais porté par un engin."),
        why: T("Each wing needs its own mast, drive and harness on the bus; past eight they crowd each other and shade one another. The ISS, the most winged spacecraft, flies eight. A design rule from what has flown, not a law of physics: the satellite cannot add wings forever to keep each one stiff.", "Chaque aile demande son mât, son moteur et son câblage sur la plateforme ; au-delà de huit, elles s'encombrent et se font de l'ombre. L'ISS, l'engin le plus ailé, en porte huit. Une règle de conception tirée de ce qui a volé, pas une loi physique : le satellite ne peut pas ajouter des ailes sans fin pour garder chacune rigide."),
        formula: [`ratio = wings / ${L.max_solar_wings ?? 8}`],
        steps: [S("Wings", "Ailes", `${s.solar_wings}`), S("Most ever flown (ISS)", "Maximum jamais porté (ISS)", `${L.max_solar_wings ?? 8}`)],
        levers: T("Bigger, higher-efficiency wings (stiffness then binds), or assemble in orbit: each module brings its own wings.", "Des ailes plus grandes ou des cellules plus efficaces (la rigidité limite alors), ou l'assemblage en orbite : chaque module apporte ses ailes."),
        caveat: T("Eight is the ISS count, not a hard maximum: a dedicated bus could carry more, at a mass and complexity the model does not count.", "Huit est le compte de l'ISS, pas un maximum absolu : une plateforme dédiée pourrait en porter plus, pour une masse et une complexité que le modèle ne compte pas."),
        sources: sourcesOf("nasa_irosa", "iss_saw_modal_2010"),
      };
    case "deployed_area":
      return {
        what: T("Total area of solar wings and radiators against the largest ever deployed in orbit.", "Surface totale des ailes solaires et des radiateurs face à la plus grande jamais déployée en orbite."),
        why: T("The ISS arrays (~3,000 m²) are the record. Beyond, nothing has been designed or flown: a heritage limit, not a law of physics.", "Les panneaux de l'ISS (~3 000 m²) sont le record. Au-delà, rien n'a été conçu ni volé : une limite d'expérience, pas une loi physique."),
        formula: ["solar area = array power / (1,361 W/m² × efficiency × packing)", "radiator area = heat / (faces × (εσT⁴ − absorbed))", "ratio = total / 3,000 m²"],
        steps: [
          S("Solar wings", "Ailes solaires", `${n(sat.area_m2.solar, 0)} m² (${n(sat.power.array_bol_kw, 0)} kW, ${n(solar.efficiency * 100, 1)} % × ${n(solar.packing * 100, 0)} %)`),
          S("Radiators", "Radiateurs", `${n(sat.area_m2.radiators, 0)} m² (${n(sat.thermal.heat_kw, 0)} kW at ${n(s.radiator_temp_k, 0)} K)`),
          S("Total", "Total", `${n(sat.area_m2.total, 0)} m² (${n(sat.kpi.m2_per_kw, 1)} m²/kW)`),
          S("ISS arrays", "Panneaux de l'ISS", `${n(L.max_deployed_area_heritage_m2, 0)} m²`),
        ],
        levers: T("Hotter radiators (area falls as T⁴), better cells, or accept going beyond heritage.", "Des radiateurs plus chauds (la surface baisse en T⁴), de meilleures cellules, ou accepter de sortir de l'expérience."),
        sources: sourcesOf(solar.sources, "nasa_irosa"),
      };
    case "junction_temp":
      return {
        what: T("Temperature of the GPU silicon, against the maximum the chip is rated for.", "Température du silicium des GPU, face au maximum garanti par le fabricant."),
        why: T("In space heat only leaves by radiation. The chip sits above the radiator by the drop across the cold plate and the coolant loop.", "Dans l'espace, la chaleur ne part que par rayonnement. La puce est plus chaude que le radiateur de l'écart de la plaque froide et de la boucle."),
        formula: ["T_junction = T_radiator + ΔT(cold plate + loop)", "radiator flux = faces × (εσT⁴ − absorbed)", "absorbed = ε F q_IR + α F a S k + α S f_sun + structure (F: Earth view factor, α new or aged)"],
        steps: [
          S("Radiator temperature", "Température des radiateurs", `${n(sat.thermal.radiator_temp_k, 0)} K`),
          S("Absorbed per face at end of life", "Absorbé par face en fin de vie", `${n(sat.thermal.absorbed_w_m2, 0)} W/m² (+${n(sat.reliability.coating_delta_w_m2, 0)} from the aged coating)`),
          S("Cold plate and loop drop", "Écart plaque froide + boucle", `${n(cat.thermal_loop.chip_to_radiator_dt_k, 0)} K`),
          S("Junction on day one", "Jonction au premier jour", `${n(sat.thermal.junction_bol_k - 273.15, 0)} °C`),
          S("Junction at end of life", "Jonction en fin de vie", `${n(sat.thermal.junction_k, 0)} K = ${n(sat.thermal.junction_k - 273.15, 0)} °C`),
          S(`Maximum for ${gpu.name}`, `Maximum pour ${gpu.name}`, `${n(gpu.t_junction_max_k - 273.15, 0)} °C`),
          S("Radiator flux at this temperature", "Flux des radiateurs à cette température", `${n(sat.thermal.flux_w_m2, 0)} W/m²`),
        ],
        levers: T("Cooler radiators (bigger and heavier), or a better cold plate. A cooler junction also makes the GPUs live longer (×2 every ~10 °C).", "Des radiateurs plus froids (plus grands et plus lourds), ou une meilleure plaque froide. Une jonction plus froide fait aussi vivre les GPU plus longtemps (×2 tous les ~10 °C)."),
        caveat: T("The radiators are sized for end of life: UV and atomic oxygen darken the coating (Ag/FEP absorptance 0.08 → 0.20).", "Les radiateurs sont dimensionnés pour la fin de vie : les UV et l'oxygène atomique foncent le revêtement (absorptance Ag/FEP 0,08 → 0,20)."),
        sources: sourcesOf(rad.sources, cat.thermal_loop.sources, gpu.sources, "nasa_coatings"),
      };
    case "propellant":
      return {
        what: T("Share of the satellite's mass that is propellant to fight drag over its life.", "Part de la masse du satellite qui est de l'ergol pour compenser la traînée sur sa vie."),
        why: T("The thin air of low orbit slows big wings down; without reboost the satellite falls. Past ~20 % of the mass, fuel starts to dominate the design.", "L'air raréfié de l'orbite basse freine les grandes ailes ; sans poussée, le satellite retombe. Au-delà de ~20 % de la masse, l'ergol domine le design."),
        formula: ["drag = ½ ρ v² Cd A_frontal", "Δv per year = drag / mass × seconds per year", "propellant = dry × (e^(Δv / (Isp·g₀)) − 1)"],
        steps: [
          S("Altitude", "Altitude", `${n(s.altitude_km, 0)} km`),
          S("Drag", "Traînée", `${n(sat.propulsion.drag_n * 1000, 2)} mN`),
          S("Δv per year", "Δv par an", `${n(sat.propulsion.dv_per_year_m_s, 1)} m/s`),
          S("Over the lifetime", "Sur la durée de vie", `${n(sat.propulsion.dv_total_m_s, 0)} m/s (${s.lifetime_years} years)`),
          S("Propellant", "Ergol", `${n(sat.propulsion.propellant_kg, 0)} kg = ${n((sat.propulsion.propellant_kg / sat.mass_kg.total) * 100, 1)} %`),
        ],
        levers: T("Fly higher (but radiation grows), a higher-Isp thruster, or a shorter mission.", "Voler plus haut (mais les radiations augmentent), un propulseur à plus grand Isp, ou une mission plus courte."),
        caveat: T("Air density from a mean solar-activity profile.", "Densité de l'air selon un profil d'activité solaire moyen."),
        sources: sourcesOf(find(cat.thrusters, s.thruster).sources),
      };
    case "debris_sat": {
      return {
        what: T("Expected hits over the lifetime by debris of 1 cm and more.", "Impacts attendus sur la durée de vie par des débris de 1 cm et plus."),
        why: T("Objects under ~10 cm are not tracked, so they cannot be dodged, yet a 1 cm hit can break a wing or a radiator line of a single satellite.", "Les objets de moins de ~10 cm ne sont pas suivis, donc impossibles à éviter, mais un impact de 1 cm peut casser une aile ou une ligne de radiateur d'un satellite seul."),
        formula: ["hits = flux≥1cm(altitude) × area × time"],
        steps: [
          S("Flux (≥1 cm)", "Flux (≥1 cm)", `${n(debrisFlux(s.altitude_km, cat), 1)} /km²/yr`),
          S("Area exposed", "Surface exposée", `${n(sat.area_m2.total, 0)} m²`),
          S("Time", "Durée", `${s.lifetime_years} years`),
          S("Expected hits", "Impacts attendus", lim ? n(lim.value, 2) : "—"),
          S("Accepted", "Accepté", lim ? n(lim.limit, 1) : "—"),
        ],
        levers: T("Fly below ~600 km (the flux peaks near 800 km), less area, or Whipple shields on the lines.", "Voler sous ~600 km (le flux culmine vers 800 km), moins de surface, ou des boucliers Whipple sur les lignes."),
        caveat: T("Flux from ESA MASTER / NASA ORDEM orders of magnitude, about ×3 either way.", "Flux d'après les ordres de grandeur ESA MASTER / NASA ORDEM, à ×3 près."),
        sources: sourcesOf("nasa_ordem_32", "esa_env_2026"),
      };
    }
    case "station_debris": {
      const cellKg = sat.mass_kg.total;
      const d = lethalDebrisCm(cellKg, cat);
      const k = cat.physics.debris_lethality.size_exponent;
      return {
        what: T("Cells destroyed per year by untracked debris on the whole assembled satellite.", "Cellules détruites par an par des débris non suivis sur tout le satellite assemblé."),
        why: T("A hit destroys a module when it brings more than ~40 J per gram of it. Smaller hits (Whipple shields stop up to ~1 cm) only cost an inspection. What matters is whether losses outpace replacements.", "Un impact détruit un module quand il apporte plus de ~40 J par gramme de ce module. Les plus petits (les boucliers Whipple arrêtent jusqu'à ~1 cm) ne coûtent qu'une inspection. La question est de savoir si les pertes dépassent les remplacements."),
        formula: ["d_lethal = ∛(6 · 2·40 J/g · M / v² / (π ρ))", `losses = flux≥1cm(altitude) × d_lethal^-${n(k, 1)} × area`],
        steps: [
          S("Cell mass", "Masse d'une cellule", `${n(cellKg / 1000, 2)} t`),
          S("Lethal debris", "Débris létal", `${n(d, 1)} cm`),
          S("Flux (≥1 cm)", "Flux (≥1 cm)", `${n(debrisFlux(s.altitude_km, cat), 1)} /km²/yr`),
          S("Area exposed", "Surface exposée", `${n(r.node.area_m2, 0)} m²`),
          S("Cells lost per year", "Cellules perdues par an", lim ? n(lim.value, 3) : "—"),
          S("Replacement capacity", "Capacité de remplacement", lim ? `${n(lim.limit, 0)} /yr` : "—"),
        ],
        levers: T("Fly below ~600 km (the flux peaks near 800 km), heavier modules (a bigger lethal size), or more replacement flights.", "Voler sous ~600 km (le flux culmine vers 800 km), des modules plus lourds (taille létale plus grande), ou plus de vols de remplacement."),
        caveat: T("Flux about ×3 either way; the d^-1.5 size law and the 40 J/g threshold are orders of magnitude. All the area counts as exposed, which is prudent: a wing hit rarely kills a module.", "Flux à ×3 près ; la loi en d^-1,5 et le seuil de 40 J/g sont des ordres de grandeur. Toute la surface compte comme exposée, ce qui est prudent : un impact sur une aile tue rarement un module."),
        sources: sourcesOf("nasa_breakup_40jg", "nasa_ordem_32", "esa_env_2026"),
      };
    }
    case "tid_lifetime": {
      const rr = sat.radiation;
      return {
        what: T("Radiation dose the chips absorb over the mission (with a ×2 design margin), against the dose where commercial memory starts to fail.", "Dose de radiation absorbée par les puces sur la mission (marge ×2), face à la dose où la mémoire commerciale commence à lâcher."),
        why: T("Trapped protons and electrons slowly damage transistors; HBM is the weakest part (~2 krad in Google's Suncatcher tests).", "Les protons et électrons piégés abîment lentement les transistors ; la HBM est le maillon faible (~2 krad dans les tests Suncatcher de Google)."),
        formula: ["dose rate = AP8/AE8 belts behind the shielding thickness", `design dose = rate × years × ${n(cat.radiation.design_margin, 0)}`],
        steps: [
          S("Shielding", "Blindage", `${n(rr.shield_mm, 1)} mm of aluminium (${n(s.shielding_kg_per_gpu, 1)} kg per GPU)`),
          S("Design dose", "Dose de conception", `${n(rr.design_krad, 2)} krad`),
          S("Tolerance", "Tolérance", `${n(rr.tid_tolerance_krad, 1)} krad`),
        ],
        levers: T("More shielding, a lower orbit (fewer protons under ~500 km) or a shorter mission.", "Plus de blindage, une orbite plus basse (moins de protons sous ~500 km) ou une mission plus courte."),
        sources: sourcesOf(cat.radiation.sources),
      };
    }
    case "radiation_restarts": {
      const rw = r.radiation;
      const tr = cat.radiation.training;
      return {
        what: T("Whether adding GPUs to one synchronous group still adds useful compute, once radiation crashes are counted.", "Si ajouter des GPU à un groupe synchrone ajoute encore du calcul utile, une fois les plantages dus aux radiations comptés."),
        why: T("A proton can crash a GPU or flip a memory bit. In synchronous training one crash stops the whole group, which reloads its last checkpoint. The bigger the group, the more often it stops: past a size, it loses more than it gains.", "Un proton peut planter un GPU ou basculer un bit de mémoire. En entraînement synchrone, un plantage arrête tout le groupe, qui recharge son dernier point de reprise. Plus le groupe est grand, plus il s'arrête : au-delà d'une taille, il perd plus qu'il ne gagne."),
        formula: ["λ = GPUs × crashes per GPU-year", "waste = √(2 C λ) + λ R + λ_SDC t_step   (Young's optimal checkpoints)", "marginal = d(useful compute)/dN = 1.5 √(2Cλ) + 2 (λR + λ_SDC t)", "limit: marginal ≤ 1"],
        steps: [
          S("GPUs in the synchronous group", "GPU dans le groupe synchrone", n(rw.domain_gpus, 0)),
          S("Crashes per day in the group", "Plantages par jour dans le groupe", n(rw.interrupts_per_day, 2)),
          S("Checkpoint, restart", "Point de reprise, redémarrage", `C = ${tr.checkpoint_s} s, R = ${tr.restart_s} s`),
          S("Time lost", "Temps perdu", `${n(rw.waste * 100, 1)} %`),
          S("Marginal", "Marginal", n(rw.marginal, 2)),
        ],
        range: {
          low: rw.marginal * 0.3, mid: rw.marginal, high: rw.marginal * 1.5, unit: "",
          note: T("Low: an uncorrectable HBM error only kills one step instead of the job (the deciding assumption). High: crash rates 50 % above Suncatcher's beam tests.", "Bas : une erreur HBM non corrigible ne tue qu'un pas, pas le travail (l'hypothèse qui tranche). Haut : taux de plantage 50 % au-dessus des tests sous faisceau de Suncatcher."),
        },
        levers: T("Fly lower, add shielding, use DiLoCo (each node is its own group), or checkpoint faster.", "Voler plus bas, blinder plus, passer en DiLoCo (chaque nœud est son propre groupe), ou des points de reprise plus rapides."),
        caveat: T("Crash rates come from ground beam tests (Suncatcher, TPU v6e), calibrated so Llama 3's ground failures give its 90 % goodput.", "Taux de plantage tirés de tests sous faisceau au sol (Suncatcher, TPU v6e), calés pour que les pannes de Llama 3 au sol donnent ses 90 % de temps utile."),
        sources: sourcesOf(cat.radiation.sources),
      };
    }
    case "isl_bandwidth":
      return explainGradients(sc, r);
    case "isl_range":
      return {
        what: T("Distance to the nearest node, against how far the laser terminal can hold a link.", "Distance au nœud le plus proche, face à la portée du terminal laser."),
        why: T("A laser beam spreads with distance: past its range, too few photons reach the receiver for the rated rate.", "Un faisceau laser s'élargit avec la distance : au-delà de sa portée, trop peu de photons atteignent le récepteur pour tenir le débit."),
        formula: ["neighbour distance from the constellation geometry (planes, satellites per plane, altitude)"],
        steps: [
          S("Nearest node", "Nœud le plus proche", `${n(r.fleet.neighbour_km, r.fleet.neighbour_km < 10 ? 2 : 0)} km`),
          S(`Range of ${isl.name}`, `Portée de ${isl.name}`, `${n(isl.range_km, 0)} km`),
          S("Light time one way", "Temps de trajet de la lumière", `${n((r.fleet.neighbour_km / 299792) * 1000, 2)} ms`),
        ],
        levers: T("More satellites per plane (closer neighbours) or a longer-range terminal.", "Plus de satellites par plan (voisins plus proches) ou un terminal à plus longue portée."),
        sources: sourcesOf(isl.sources),
      };
    case "model_fit": {
      const minGpus = r.workload.min_gpus_per_replica;
      return {
        what: T("Whether one node has enough GPU memory to hold a full training copy of the model.", "Si un nœud a assez de mémoire GPU pour contenir une copie d'entraînement complète du modèle."),
        why: T("Training keeps the weights, their gradients and the optimiser state in memory: about 12 to 16 bytes per parameter. A node that cannot hold a copy must split the model with other nodes, and splitting a model needs datacenter bandwidth at every step.", "L'entraînement garde en mémoire les poids, leurs gradients et l'état de l'optimiseur : 12 à 16 octets par paramètre. Un nœud qui ne tient pas une copie doit partager le modèle avec d'autres, et partager un modèle demande le débit d'un datacenter à chaque pas."),
        formula: ["memory = parameters × bytes per parameter", "GPUs needed = memory / HBM per GPU"],
        steps: [
          S("Model", "Modèle", `${wl.name}: ${n(wl.params_t, 2)}T parameters`),
          S("Bytes per parameter", "Octets par paramètre", `${wl.bytes_per_param} (weights + gradients + optimiser)`),
          S("Memory", "Mémoire", `${n((wl.params_t * wl.bytes_per_param), 1)} TB`),
          S("HBM per GPU", "HBM par GPU", `${gpu.hbm_gb} GB (${gpu.name})`),
          S("GPUs needed", "GPU nécessaires", n(minGpus, 0)),
          S("GPUs in one node", "GPU dans un nœud", n(r.node.gpus, 0)),
        ],
        range: {
          low: Math.ceil((wl.params_t * 1e12 * 8) / (gpu.hbm_gb * 1e9)), mid: minGpus, high: Math.ceil((wl.params_t * 1e12 * 18) / (gpu.hbm_gb * 1e9)), unit: "GPUs",
          note: T("Low: 8 bytes per parameter (FP8 weights and an 8-bit optimiser). High: 18 (mixed precision with FP32 master weights and Adam).", "Bas : 8 octets par paramètre (poids FP8 et optimiseur 8 bits). Haut : 18 (précision mixte avec poids maîtres FP32 et Adam)."),
        },
        levers: T("Bigger nodes (assemble in orbit), GPUs with more HBM, or a smaller model.", "Des nœuds plus gros (assemblés en orbite), des GPU avec plus de HBM, ou un modèle plus petit."),
        caveat: T("Activations are left out: they add memory that recomputation can trade for compute.", "Les activations sont laissées de côté : elles ajoutent de la mémoire que le recalcul peut échanger contre du calcul."),
        sources: sourcesOf(wl.sources as string[] | undefined, gpu.sources),
      };
    }
    case "cluster_spacing":
      return {
        what: T("Distance between nodes flying in formation, against the safe distance for their size.", "Distance entre nœuds en formation, face à la distance de sécurité pour leur taille."),
        why: T("Big structures drift and need room to avoid collisions; Suncatcher flies ~100–200 m apart for small satellites.", "Les grandes structures dérivent et ont besoin de place pour éviter les collisions ; Suncatcher vole à ~100–200 m pour de petits satellites."),
        formula: [`minimum spacing = ${L.min_cluster_spacing_spans} × node span`],
        steps: [
          S("Node span", "Envergure d'un nœud", `${n(r.node.span_m, 0)} m`),
          S("Minimum spacing", "Espacement minimum", lim ? `${n(lim.value, 2)} km` : "—"),
          S("Chosen spacing", "Espacement choisi", `${n(sc.fleet.cluster_spacing_km, 2)} km`),
        ],
        levers: T("Spread the formation (but short-range optics lose range), or smaller nodes.", "Écarter la formation (mais les optiques courte portée perdent en portée), ou des nœuds plus petits."),
        sources: sourcesOf("suncatcher"),
      };
    case "training_window": {
      const renewals = Math.max(0, sc.renewals ?? 0);
      const life = s.lifetime_years * (1 + renewals);
      return {
        what: T("Days the training run needs, against the days when the whole fleet is up at once.", "Jours d'entraînement nécessaires, face aux jours où toute la flotte est en orbite en même temps."),
        why: T("A run needs every node: it starts when the last one is launched and must end before the first one retires. Deploying for years eats into the life of the first satellites. Renewals replace the whole fleet at end of life, so the window grows, and each one is paid in the total cost.", "L'entraînement a besoin de tous les nœuds : il commence quand le dernier est lancé et doit finir avant que le premier soit retiré. Déployer pendant des années ronge la vie des premiers satellites. Les renouvellements remplacent toute la flotte en fin de vie : la fenêtre s'allonge, et chacun est payé dans le coût total."),
        formula: ["window = 365.25 × max(0, life × (1 + renewals) − years of launches)", "ratio = training days / window"],
        steps: [
          S("Training", "Entraînement", lim ? `${n(lim.value, 0)} ${tr("days", "jours")}` : "—"),
          S("Life of each satellite", "Vie de chaque satellite", `${s.lifetime_years} ${tr("years", "ans")}${renewals > 0 ? ` × (1 + ${renewals} ${tr(renewals > 1 ? "renewals" : "renewal", renewals > 1 ? "renouvellements" : "renouvellement")}) = ${n(life, 0)} ${tr("years", "ans")}` : ""}`),
          S("Years of launches", "Années de lancements", n(r.fleet.launch_years, r.fleet.launch_years < 1 ? 2 : 1)),
          S("Window", "Fenêtre", lim ? `${n(lim.limit, 0)} ${tr("days", "jours")}` : "—"),
        ],
        levers: T("More nodes or GPUs (a shorter run), a faster launcher, a longer life, or paid renewals of the fleet.", "Plus de nœuds ou de GPU (un entraînement plus court), un lanceur plus rapide, une vie plus longue, ou des renouvellements payés de la flotte."),
        caveat: T("Assumes every node is needed from start to finish; an elastic run could start on part of the fleet.", "Suppose que tous les nœuds sont nécessaires du début à la fin ; un entraînement élastique pourrait commencer sur une partie de la flotte."),
        sources: [],
      };
    }
    case "launch_cadence":
      return {
        what: T("Years of launches the fleet needs, against the deployment time allowed.", "Années de lancements nécessaires à la flotte, face au temps de déploiement permis."),
        why: T("Each launcher flies only so many times a year.", "Chaque lanceur ne vole qu'un certain nombre de fois par an."),
        formula: ["launches = nodes / satellites per launch (or launches per node if assembled)", "years = launches / launches per year"],
        steps: [
          S("Launches", "Lancements", n(r.fleet.launches, 0)),
          S("Per year", "Par an", `${launcher.launches_per_year} (${launcher.name})`),
          S("Years", "Années", n(r.fleet.launch_years, 1)),
          S("Allowed", "Permis", `${sc.deploy_years} years`),
        ],
        levers: T("Bigger launcher, fewer nodes, or more time.", "Un plus gros lanceur, moins de nœuds, ou plus de temps."),
        sources: sourcesOf(launcher.sources),
      };
    case "budget":
      return {
        what: T("Hardware, launches and operations over the lifetime, against the budget.", "Matériel, lancements et opérations sur la durée de vie, face au budget."),
        why: T("GPUs dominate; launch is priced per kg.", "Les GPU dominent ; le lancement est facturé au kg."),
        formula: ["capex = GPUs + hosts + solar + bus + launch", "total = capex × (1 + opex share × years) × (1 + renewals)"],
        steps: [
          S("GPUs and hosts per satellite", "GPU et hôtes par satellite", `${n((sat.cost_usd.gpus + sat.cost_usd.host) / 1e6, 1)} M USD`),
          S("Launch per satellite", "Lancement par satellite", `${n(sat.cost_usd.launch / 1e6, 1)} M USD (${n(launcher.usd_per_kg, 0)} USD/kg)`),
          S("Whole fleet", "Toute la flotte", `${n(r.cost_usd.total / 1e9, 2)} B USD`),
          S("Budget", "Budget", `${n(sc.budget_usd / 1e9, 1)} B USD`),
        ],
        levers: T("Cheaper launch, fewer GPUs, or a longer run with fewer nodes.", "Un lancement moins cher, moins de GPU, ou un entraînement plus long avec moins de nœuds."),
        sources: sourcesOf(gpu.sources, launcher.sources),
      };
    case "station_span":
      return {
        what: T("Largest dimension of the assembled satellite, against the span past which the structure gets too soft.", "Plus grande dimension du satellite assemblé, face à la taille au-delà de laquelle la structure devient trop souple."),
        why: T("The docked cells hang on parallel trusses, each held at the middle. The structure share of the mass pays for the trusses, so each metre of truss carries the same load whatever the size, and the first bending mode falls as 1/span². Under the floor, attitude control and docking shocks excite the whole structure.", "Les modules amarrés sont portés par des poutres parallèles, tenues au milieu. La part de structure de la masse paie les poutres : chaque mètre de poutre porte la même charge quelle que soit la taille, et le premier mode de flexion baisse en 1/envergure². Sous le plancher, le contrôle d'attitude et les chocs d'amarrage font vibrer toute la structure."),
        formula: ["span ≈ √(area) of the docked sheet", "μ = m_truss (1 + 1/structure share)", "f₁ = (1/2π) √(EI·j (π/span)⁴ / (2 μ (3/2 − 4/π)))", "max span: f₁ = floor"],
        steps: [S("Span", "Envergure", `${n(r.node.span_m, 0)} m`), S("First mode at this span", "Premier mode à cette envergure", `${n(stationModeHz(cat, r.node.span_m) * 1000, 1)} mHz`), S("Floor", "Plancher", `${n(stationTruss(cat).floor_hz * 1000, 0)} mHz`), S("Truss", "Poutre", `${stationTruss(cat).id}, EI ${n(stationTruss(cat).ei_n_m2 / 1e6, 0)} MN·m² (joints × ${n(cat.limits.station.joint_ei_factor, 2)}), ${n(stationTruss(cat).kg_per_m, 1)} kg/m`), S("Limit", "Limite", `${n(stationTruss(cat).max_span_m, 0)} m`)],
        levers: T("Several smaller assembled satellites linked by laser (DiLoCo) instead of one.", "Plusieurs satellites assemblés plus petits reliés par laser (DiLoCo) plutôt qu'un seul."),
        caveat: T("The engine assumes panels tile without gaps; the 3D view shows the real layout is ~1.5× bigger.", "Le moteur suppose des panneaux jointifs ; la vue 3D montre que la vraie disposition est ~1,5× plus grande."),
        sources: [],
      };
    case "station_mass":
      return {
        what: T("Mass assembled in orbit, against the ISS.", "Masse assemblée en orbite, face à l'ISS."),
        why: T("The ISS (~420 t, 42 flights over 13 years) is the most ever assembled. Beyond it is new territory: a heritage limit, not physics.", "L'ISS (~420 t, 42 vols sur 13 ans) est le plus gros assemblage jamais fait. Au-delà, c'est un territoire nouveau : une limite d'expérience, pas de physique."),
        formula: ["ratio = assembled mass / 420 t"],
        steps: [S("Assembled mass", "Masse assemblée", `${n(r.node.mass_kg / 1000, 0)} t`), S("ISS", "ISS", `${n(cat.limits.station.iss_mass_t, 0)} t`)],
        levers: T("Several smaller assembled satellites, or accept beyond-heritage assembly.", "Plusieurs satellites assemblés plus petits, ou accepter un assemblage hors expérience."),
        sources: sourcesOf("celestrak_iss"),
      };
    case "eol_capacity": {
      const rel = sat.reliability;
      const R = cat.reliability;
      const pct = (x: number, d = 0) => `${n(x * 100, d)} %`;
      return {
        what: T("Share of the GPUs that still compute at the end of the design life.", "Part des GPU qui calculent encore à la fin de la durée de vie."),
        why: T("In a ground data center technicians swap dead GPUs every day. In orbit nobody does, unless robots are flown. GPUs die from wear (faster when hot), from radiation dose (HBM first) and from heavy-ion latch-up.", "Au sol, des techniciens remplacent chaque jour les GPU morts. En orbite, personne ne le fait, sauf si on envoie des robots. Les GPU meurent d'usure (plus vite à chaud), de la dose de radiation (la HBM d'abord) et du latch-up des ions lourds."),
        formula: [
          "λ(t) = λ₀ × AF_T × (1 + dose(t) / HBM tolerance) + λ_latch-up",
          "AF_T = exp(Eₐ/k_B × (1/T_ref − 1/T_junction))   (Arrhenius, Eₐ = 0.7 eV)",
          "slots filled: dN/dt = −λ N, a cold spare fills each empty slot",
          `limit: share at end of life ≥ ${pct(cat.limits.min_eol_capacity)}`,
        ],
        steps: [
          S("Base wear rate at 92 °C, no dose", "Usure de base à 92 °C, sans dose", `${pct(R.gpu.failures_per_year, 1)} per year`),
          S("Temperature factor (junction at end of life)", "Facteur de température (jonction en fin de vie)", `×${n(rel.temperature_factor, 2)} at ${n(sat.thermal.junction_k - 273.15, 0)} °C`),
          S("Dose", "Dose", `${n(sat.radiation.dose_rad_per_yr, 0)} rad/yr: ×${n(1 + (rel.rates.dose_krad_yr * s.lifetime_years) / rel.rates.tolerance_krad, 2)} at end of life`),
          S("Latch-up", "Latch-up", `${pct(rel.latchup_per_gpu_yr, 2)} per year`),
          S("Failure rate, day one → end of life", "Taux de panne, premier jour → fin de vie", `${pct(rel.gpu_failures_per_yr, 1)} → ${pct(rel.gpu_failures_per_yr_eol, 1)} per year`),
          S("Cold spares on board", "GPU de réserve à bord", pct(rel.spare_fraction)),
          S("Servicing", "Entretien", rel.repairable ? `robots, resupply every ${n((rel.service_interval_years ?? 0) * 12, 0)} months` : "none"),
          S("Still working at end of life", "Encore en service en fin de vie", pct(rel.capacity_eol, 1)),
          S("Average over the life", "Moyenne sur la vie", pct(rel.capacity_mean, 1)),
        ],
        range: {
          low: Math.min(1, Math.exp(-0.12 * (rel.service_interval_years ?? s.lifetime_years)) * (1 + rel.spare_fraction)),
          mid: rel.capacity_eol,
          high: Math.min(1, Math.exp(-0.03 * (rel.service_interval_years ?? s.lifetime_years)) * (1 + rel.spare_fraction)),
          unit: "",
          note: T("Low: 12 %/yr (Turyshev's design assumption for a 5 kW compute cartridge). High: 3 %/yr (ground clusters, where most interruptions are fixed by a restart). No GPU failure rate has been measured in orbit yet.", "Bas : 12 %/an (hypothèse de conception de Turyshev pour une cartouche de calcul de 5 kW). Haut : 3 %/an (grappes au sol, où la plupart des interruptions se règlent par un redémarrage). Aucun taux de panne de GPU n'a encore été mesuré en orbite."),
        },
        levers: T("Cold spare GPUs (+10 % to +80 %), a cooler junction (×2 life every ~10 °C), latch-up protection, robotic servicing (pays off from ~1 MW), or a shorter life.", "Des GPU de réserve éteints (+10 % à +80 %), une jonction plus froide (×2 de durée de vie tous les ~10 °C), une protection contre le latch-up, l'entretien par robots (rentable dès ~1 MW), ou une vie plus courte."),
        caveat: T("The 3-12 %/yr range is a scenario built from ground interruptions (Meta, Delta) and published design assumptions, not a measurement. Spares swapped in are assumed to age like the others from then on.", "La fourchette 3-12 %/an est un scénario construit à partir des interruptions au sol (Meta, Delta) et d'hypothèses de conception publiées, pas une mesure. Une réserve mise en service vieillit ensuite comme les autres."),
        sources: sourcesOf(R.sources),
      };
    }
    case "latchup": {
      const rel = sat.reliability;
      const L = cat.reliability.latchup;
      return {
        what: T("GPUs destroyed each year by heavy-ion latch-up, against 1 % a year.", "GPU détruits chaque année par latch-up des ions lourds, face à 1 % par an."),
        why: T("A galactic heavy ion can open a parasitic path in the silicon that shorts the supply. Unless the power is cut within a millisecond, the chip burns. The geomagnetic field shields low inclinations; polar and sun-synchronous orbits see far more ions.", "Un ion lourd galactique peut ouvrir un chemin parasite dans le silicium qui court-circuite l'alimentation. Si on ne coupe pas le courant en moins d'une milliseconde, la puce grille. Le champ magnétique protège les faibles inclinaisons ; les orbites polaires et héliosynchrones voient bien plus d'ions."),
        formula: ["λ_latch-up = rate without protection × inclination factor × (1 − share caught by the cutoff)"],
        steps: [
          S("Without protection, polar orbit", "Sans protection, orbite polaire", `${n(L.per_gpu_year_unprotected * 100, 1)} % per GPU-year`),
          S("Inclination factor", "Facteur d'inclinaison", `×${n(rel.latchup_per_gpu_yr > 0 && s.latchup_protection !== false ? rel.latchup_per_gpu_yr / (L.per_gpu_year_unprotected * (1 - L.protection_coverage)) : rel.latchup_per_gpu_yr / L.per_gpu_year_unprotected, 2)} at ${n(sat.orbit.inclination_deg, 0)}°`),
          S("Current-limit cutoff", "Coupure sur surintensité", s.latchup_protection === false ? "none" : `catches ${n(L.protection_coverage * 100, 0)} %`),
          S("Losses", "Pertes", `${n(rel.latchup_per_gpu_yr * 100, 2)} % per year`),
        ],
        levers: T("A current-limit cutoff on every board (standard in space electronics built from commercial parts), or a lower inclination.", "Une coupure sur surintensité sur chaque carte (classique dans l'électronique spatiale faite de composants commerciaux), ou une inclinaison plus basse."),
        caveat: T("No public heavy-ion test of a recent GPU exists: the 1-10 %/yr range is an estimate. Losses are counted in the GPU failure rate.", "Il n'existe aucun test public aux ions lourds d'un GPU récent : la fourchette 1-10 %/an est une estimation. Les pertes sont comptées dans le taux de panne des GPU."),
        sources: sourcesOf("suncatcher", "estimate"),
      };
    }
    case "ao_erosion": {
      const rel = sat.reliability;
      const AO = cat.reliability.atomic_oxygen;
      return {
        what: T("Film thickness of the solar wings eaten by atomic oxygen over the life, against half the film.", "Épaisseur de film des ailes solaires rongée par l'oxygène atomique sur la vie, face à la moitié du film."),
        why: T("Below ~500 km the thin air is mostly single oxygen atoms. Hitting at 7.7 km/s, they burn polymer films (Kapton) atom by atom. Protective coatings stop most of it, but pinholes and cracks let some through.", "Sous ~500 km, l'air raréfié est surtout fait d'atomes d'oxygène seuls. À 7,7 km/s, ils brûlent les films polymères (Kapton) atome par atome. Les revêtements protecteurs en arrêtent la plupart, mais les trous d'épingle et les fissures en laissent passer."),
        formula: ["n_O = ρ × O share / m_O", "fluence = n_O × v × seconds", `erosion = fluence × ${AO.erosion_yield_cm3_per_atom.toExponential(0)} cm³/atom × ${n(AO.protected_yield_fraction * 100, 0)} % (protected)`],
        steps: [
          S("Altitude", "Altitude", `${n(s.altitude_km, 0)} km`),
          S("Fluence per year", "Fluence par an", `${rel.ao_fluence_cm2_yr.toExponential(1)} atoms/cm²`),
          S("Erosion over the life", "Érosion sur la vie", `${n(rel.ao_erosion_um, 1)} µm`),
          S("Allowed", "Permis", `${n(rel.ao_allowed_um, 1)} µm (half of a ${AO.film_um} µm film)`),
        ],
        range: {
          low: rel.ao_erosion_um / 5, mid: rel.ao_erosion_um, high: rel.ao_erosion_um * 3, unit: "µm",
          note: T("The engine's air is that of near solar maximum (×5 less at minimum). High: coating flaws let 3 % of the bare erosion through.", "L'air du moteur est celui d'un maximum solaire (×5 de moins au minimum). Haut : les défauts du revêtement laissent passer 3 % de l'érosion nue."),
        },
        levers: T("Fly higher, use oxide-coated films (SiOx) or atomic-oxygen resistant polyimides, or plan to replace the wings.", "Voler plus haut, des films revêtus d'oxyde (SiOx) ou des polyimides résistants à l'oxygène atomique, ou prévoir de remplacer les ailes."),
        sources: sourcesOf("nasa_nepp_ao", "estimate"),
      };
    }
    case "thermal_cycling": {
      const rel = sat.reliability;
      const TC = cat.reliability.thermal_cycling;
      return {
        what: T("Fatigue of the solder joints under the GPUs from the eclipse power cycles, against failure.", "Fatigue des soudures sous les GPU due aux cycles d'éclipse, face à la rupture."),
        why: T("Each eclipse the compute throttles down, the chips and their boards cool, then heat again. The silicon, the package and the board expand differently, and the solder balls between them crack after enough cycles.", "À chaque éclipse, le calcul ralentit, les puces et leurs cartes refroidissent, puis chauffent à nouveau. Le silicium, le boîtier et la carte se dilatent différemment, et les billes de soudure entre eux se fissurent après assez de cycles."),
        formula: ["ΔT = (T_radiator − T_radiator,eclipse) × (1 − e^(−t_eclipse/τ)) + loop drop", `cycles allowed = ${TC.ref_cycles} × (${TC.ref_dt_k} K / ΔT)^${TC.exponent}   (Coffin-Manson)`, "damage = cycles over the life / cycles allowed   (Miner)"],
        steps: [
          S("Eclipses per year", "Éclipses par an", n(rel.cycles_per_yr, 0)),
          S("Power during eclipse", "Puissance pendant l'éclipse", `${n(s.eclipse_load_fraction * 100, 0)} %`),
          S("Junction swing", "Écart de la jonction", `${n(rel.cycle_dt_k, 0)} K`),
          S("Cycles allowed", "Cycles permis", n(rel.cycles_allowed, 0)),
          S("Damage over the life", "Dommage sur la vie", n(rel.cycling_damage, 2)),
        ],
        levers: T("Keep the GPUs running through eclipses (a bigger battery), a dawn-dusk orbit high enough to avoid eclipses, or boards with underfill.", "Garder les GPU allumés pendant les éclipses (batterie plus grosse), une orbite aube-crépuscule assez haute pour éviter les éclipses, ou des cartes avec « underfill »."),
        caveat: T("Restarts after radiation crashes also cycle the chips; they are left out (short, partial cycles).", "Les redémarrages après un plantage dû aux radiations font aussi des cycles ; ils sont laissés de côté (cycles courts et partiels)."),
        sources: sourcesOf("nasa_nepp_ao", "estimate"),
      };
    }
    case "obsolescence":
      return {
        what: T("The design life, against the years after which the GPUs are economically obsolete.", "La durée de vie prévue, face aux années après lesquelles les GPU sont dépassés économiquement."),
        why: T("Each new GPU generation does 2-3× more per watt. In orbit power is the scarce resource, so an old GPU wastes it. Ground operators depreciate servers over 5-6 years.", "Chaque nouvelle génération de GPU fait 2 à 3 fois plus par watt. En orbite, l'électricité est la ressource rare : un vieux GPU la gaspille. Au sol, les serveurs sont amortis sur 5 à 6 ans."),
        formula: ["cost per MW over 20 years = total × 20 / min(life, economic life)"],
        steps: [S("Design life", "Durée de vie prévue", `${s.lifetime_years} years`), S("Economic life", "Durée de vie économique", `${cat.economics.economic_life_years} years`)],
        levers: T("A shorter design life, or robotic servicing that swaps in newer GPUs.", "Une durée de vie plus courte, ou un entretien par robots qui installe des GPU plus récents."),
        sources: [],
      };
    case "power_supply":
    case "battery_energy":
    case "adcs_momentum":
    case "body_radiator_area":
      return lim
        ? {
            what: T(lim.label, lim.label),
            why: T(lim.detail, lim.detail),
            formula: [],
            steps: [S("Value", "Valeur", `${n(lim.value, 2)} ${lim.unit}`), S("Limit", "Limite", `${n(lim.limit, 2)} ${lim.unit}`)],
            levers: T("Switch the part back to Auto, or size it by hand above the need.", "Remettre la pièce en Auto, ou la dimensionner à la main au-dessus du besoin."),
            sources: [],
          }
        : null;
    default:
      return null;
  }
}

/** Gradient exchange between nodes: the sheet behind the laser bandwidth limit. */
export function explainGradients(sc: Scenario, r: ScenarioResult): Explanation {
  const cat = catalog;
  const net = cat.networking;
  const wl = find(cat.models, sc.workload);
  const gpu = find(cat.gpus, sc.satellite.gpu);
  const isl = find(cat.isl_terminals, sc.satellite.isl);
  const w = r.workload;
  const nodes = r.fleet.nodes;
  const pf = trainPflopsPerGpu(gpu, wl);
  const ring = (2 * (nodes - 1)) / Math.max(1, nodes);
  const diloco = w.fits_in_node && sc.strategy === "diloco" && nodes > 1;
  const sparse = w.fits_in_node && (sc.strategy === "sparseloco" || sc.strategy === "pipeline") && nodes > 1;
  const dp = w.fits_in_node && !diloco && !sparse && nodes > 1;
  const piped = !w.fits_in_node && sc.strategy === "pipeline" && nodes > 1;
  const terminals = sc.satellite.isl_count * (r.node.type === "station" ? r.node.cells : 1);
  const lat = (r.fleet.neighbour_km / 299792) * 1000; // ms one way
  const common = [
    S("Model", "Modèle", `${wl.name}: ${n(wl.params_t, 2)}T parameters, ${n(wl.params_t * wl.active_fraction * 1000, 0)}B active per token`),
    S("Batch per step", "Lot par pas", `${n(net.batch_tokens_m, 0)} M tokens`),
  ];
  const provided = S("Provided by the lasers", "Fourni par les lasers", `${terminals} × ${isl.name} = ${n(w.provided_gbps_per_node / 1000, 2)} Tbit/s`);
  const latency = S("Light time to the nearest node", "Temps de lumière jusqu'au voisin", `${n(lat, 2)} ms one way (${n(r.fleet.neighbour_km, 0)} km)`);
  const sources = sourcesOf("streaming_diloco", "decoupled_diloco", "diloco", "diloco_scaling", "deepseek_v4", "nvidia_tfu", "starlink_tech", "nasa_tbird", isl.sources);
  const sparseSources = sourcesOf("sparseloco", "covenant_72b", "het_sparseloco", "diloco_scaling", "starlink_tech", isl.sources);
  const demonstrated = T(
    "Demonstrated in orbit: Starlink lasers up to ~200 Gbit/s per link, NASA TBIRD 200 Gbit/s (2023). Short-range optics at 1.6 Tbit/s (Suncatcher) are lab results.",
    "Démontré en orbite : lasers Starlink jusqu'à ~200 Gbit/s par lien, TBIRD de la NASA à 200 Gbit/s (2023). Les optiques courte portée à 1,6 Tbit/s (Suncatcher) sont des résultats de laboratoire.",
  );
  if (diloco) {
    const t = w.step_s;
    const mid = w.required_gbps_per_node;
    return {
      what: T("Bandwidth each node must send so the DiLoCo replicas stay in step, against what its laser terminals provide.", "Débit que chaque nœud doit envoyer pour que les répliques DiLoCo restent synchronisées, face à ce que fournissent ses terminaux laser."),
      why: T(
        "With DiLoCo every node trains its own full copy of the model and only exchanges an 'outer gradient' (how far its weights moved) every so often. The whole model's worth of numbers still has to cross the lasers, quantised to 4 bits, and the latest results (Streaming and Decoupled DiLoCo, 2025–2026) need it through within ~10 training steps to keep ~95 % of the compute busy.",
        "Avec DiLoCo, chaque nœud entraîne sa propre copie complète du modèle et n'échange qu'un « gradient externe » (de combien ses poids ont bougé) de temps en temps. L'équivalent de tout le modèle doit quand même passer par les lasers, quantifié sur 4 bits, et les derniers résultats (Streaming et Decoupled DiLoCo, 2025–2026) demandent de le faire passer en ~10 pas d'entraînement pour garder ~95 % du calcul occupé.",
      ),
      formula: [
        "t_step = 6 × active params × batch / (GPUs × PFLOPS × MFU)",
        "volume per sync = 2(M−1)/M × params × 4 bits   (ring all-reduce)",
        `needed = volume / (${net.diloco_sync_steps} × t_step)`,
        "ratio = needed / laser bandwidth",
      ],
      steps: [
        ...common,
        S("GPUs per node", "GPU par nœud", `${n(r.node.gpus, 0)} × ${n(pf, 1)} PFLOPS × MFU ${n(wl.mfu, 2)}`),
        S("One training step", "Un pas d'entraînement", `${n(t, 2)} s`),
        S("Replicas", "Répliques", `${nodes}`),
        S("Volume each node sends per sync", "Volume envoyé par nœud et par synchro", `${n(ring, 2)} × ${n(wl.params_t, 2)}T × 4 bits = ${n(w.sync_gbit / 8000, 2)} TB`),
        S("Time to get it through", "Temps pour le faire passer", `${net.diloco_sync_steps} × ${n(t, 2)} s = ${n(w.sync_interval_s, 0)} s`),
        S("Needed", "Nécessaire", `${n(mid / 1000, 2)} Tbit/s`),
        provided,
        latency,
      ],
      range: {
        low: mid / 10 / 1000, mid: mid / 1000, high: (mid * 4) / 1000, unit: "Tbit/s",
        note: T(
          "Low: the exchange spread over a classic DiLoCo period (100 steps). High: outer gradients sent unquantised in 16 bits. Median: 4 bits within 10 steps, calibrated on Streaming DiLoCo (1.1 vs 390 Gbit/s for data parallel) and Decoupled DiLoCo (0.84 vs 198 Gbit/s).",
          "Bas : l'échange étalé sur une période DiLoCo classique (100 pas). Haut : gradients externes envoyés non quantifiés sur 16 bits. Médiane : 4 bits en 10 pas, calée sur Streaming DiLoCo (1,1 vs 390 Gbit/s pour le data parallel) et Decoupled DiLoCo (0,84 vs 198 Gbit/s).",
        ),
      },
      levers: T("More laser terminals per node, longer steps (bigger batch per replica), fewer replicas, or a smaller model.", "Plus de terminaux laser par nœud, des pas plus longs (plus gros lot par réplique), moins de répliques, ou un modèle plus petit."),
      caveat: T(`Latency does not matter here: ${n(lat, 2)} ms against steps of ${n(t, 1)} s. ${demonstrated[0]} DiLoCo also costs some quality as replicas grow: ×${n(1 / (1 + (net.diloco_replica_penalty ?? 0) * Math.log2(Math.max(1, nodes)) ** 2), 2)} at ${nodes} replicas (Charles et al. 2025).`, `La latence ne compte pas ici : ${n(lat, 2)} ms face à des pas de ${n(t, 1)} s. ${demonstrated[1]} DiLoCo coûte aussi un peu de qualité quand les répliques augmentent : ×${n(1 / (1 + (net.diloco_replica_penalty ?? 0) * Math.log2(Math.max(1, nodes)) ** 2), 2)} à ${nodes} répliques (Charles et al. 2025).`),
      sources,
    };
  }
  if (sparse) {
    const t = w.step_s;
    const mid = w.required_gbps_per_node;
    const bits = net.sparseloco_bits_per_param;
    return {
      what: T("Bandwidth each node must send so the SparseLoCo replicas stay in step, against what its laser terminals provide.", "Débit que chaque nœud doit envoyer pour que les répliques SparseLoCo restent synchronisées, face à ce que fournissent ses terminaux laser."),
      why: T(
        "SparseLoCo is DiLoCo with a much smaller message: each node keeps only the largest 3 % of its outer gradient, codes them on 2 bits with their positions, and carries the rest over to the next sync (error feedback). It matched DiLoCo's loss up to 2B parameters and trained Covenant-72B over the internet (2026). The sparse messages do not add up along a ring, so each node receives one from every other replica.",
        "SparseLoCo, c'est DiLoCo avec un message bien plus petit : chaque nœud ne garde que les 3 % les plus grands de son gradient externe, les code sur 2 bits avec leur position, et reporte le reste à la synchro suivante (rétroaction d'erreur). Il a égalé DiLoCo jusqu'à 2 milliards de paramètres et a entraîné Covenant-72B par internet (2026). Les messages creux ne s'additionnent pas le long d'un anneau : chaque nœud en reçoit un de chaque autre réplique.",
      ),
      formula: [
        "t_step = 6 × active params × batch / (GPUs × PFLOPS × MFU)",
        `volume per sync = (M−1) × params × ${n(bits, 2)} bit   (top 3 %, 2-bit values + indices, all-gather)`,
        `needed = volume / (${net.diloco_sync_steps} × t_step)`,
      ],
      steps: [
        ...common,
        S("GPUs per node", "GPU par nœud", `${n(r.node.gpus, 0)} × ${n(pf, 1)} PFLOPS × MFU ${n(wl.mfu, 2)}`),
        S("One training step", "Un pas d'entraînement", `${n(t, 2)} s`),
        S("Replicas", "Répliques", `${nodes}`),
        S("Volume each node receives per sync", "Volume reçu par nœud et par synchro", `${nodes - 1} × ${n(wl.params_t, 2)}T × ${n(bits, 2)} bit = ${n(w.sync_gbit / 8000, 3)} TB`),
        S("Same exchange with DiLoCo (4 bits, ring)", "Même échange avec DiLoCo (4 bits, anneau)", `${n((ring * wl.params_t * 1e12 * net.diloco_bits) / 8e12, 3)} TB`),
        S("Needed", "Nécessaire", `${n(mid / 1000, 3)} Tbit/s`),
        provided,
        latency,
      ],
      range: {
        low: mid / 3 / 1000, mid: mid / 1000, high: (mid * 4) / 1000, unit: "Tbit/s",
        note: T(
          "Low: 1 % density instead of 3 % (0.085 bit per parameter, slightly worse loss). High: indices sent naively on 12 bits and 4-bit values.",
          "Bas : densité de 1 % au lieu de 3 % (0,085 bit par paramètre, perte un peu moins bonne). Haut : positions envoyées naïvement sur 12 bits et valeurs sur 4 bits.",
        ),
      },
      levers: T("Fewer, bigger replicas (the message grows with their number), longer steps, or more terminals.", "Des répliques moins nombreuses et plus grosses (le message grandit avec leur nombre), des pas plus longs, ou plus de terminaux."),
      caveat: T(
        `Maturity: measured up to 2B parameters in the lab and on a 72B run over the internet; never on a frontier model. Cheaper than DiLoCo up to ~${n((2 * net.diloco_bits) / bits, 0)} replicas, more expensive beyond.`,
        `Maturité : mesuré jusqu'à 2 milliards de paramètres en laboratoire et sur un entraînement de 72 milliards par internet ; jamais sur un modèle de pointe. Moins cher que DiLoCo jusqu'à ~${n((2 * net.diloco_bits) / bits, 0)} répliques, plus cher au-delà.`,
      ),
      sources: sparseSources,
    };
  }
  if (piped) {
    const minGpus = w.min_gpus_per_replica;
    const pp = pipelinePlan(wl, r.node.gpus, nodes, minGpus, w.provided_gbps_per_node, pf, cat);
    const P = net.pipeline;
    const d = hiddenWidth(wl, cat);
    const mid = w.required_gbps_per_node;
    const m = Math.max(P.microbatches, 4 * pp.k);
    return {
      what: T("Bandwidth each node needs when the model is split in pipeline stages across nodes, against what its lasers provide.", "Débit nécessaire à chaque nœud quand le modèle est découpé en étages de pipeline entre nœuds, face à ce que fournissent ses lasers."),
      why: T(
        "A node too small to hold the model keeps only some of its layers. Tokens flow from node to node: each passes on the activations of every token (forward) and receives their gradients (backward). Only those vectors cross the lasers, not the experts' traffic, which stays inside each node. When the lasers are too slow, the activations are projected onto 1/8 of their width (Heterogeneous SparseLoCo, 2026): about 3-4 % worse loss, made up with ~20 % more tokens. Whole pipelines then sync with each other with SparseLoCo.",
        "Un nœud trop petit pour tenir le modèle n'en garde que quelques couches. Les tokens passent de nœud en nœud : chacun transmet les activations de chaque token (aller) et reçoit leurs gradients (retour). Seuls ces vecteurs passent par les lasers, pas le trafic des experts, qui reste dans chaque nœud. Si les lasers sont trop lents, les activations sont projetées sur 1/8 de leur largeur (Heterogeneous SparseLoCo, 2026) : environ 3-4 % de perte en plus, rattrapés avec ~20 % de tokens en plus. Les pipelines complets se synchronisent ensuite entre eux avec SparseLoCo.",
      ),
      formula: [
        "k = nodes per pipeline = ⌈GPUs to hold the model / GPUs per node⌉",
        `d = (active params / ${P.d_model_coeff})^(1/3)   (hidden width)`,
        `activations per step = 2 × batch × d × ${P.act_bits} bits   (× ${P.compression_keep} if compressed)`,
        `needed = activations / (${P.comm_window} × t_step) + SparseLoCo of the stage between pipelines`,
        "bubble = (k − 1) / (microbatches + k − 1)",
      ],
      steps: [
        S("Model", "Modèle", `${wl.name}: needs ${n(minGpus, 0)} GPUs to hold one copy`),
        S("Nodes per pipeline", "Nœuds par pipeline", `${pp.k} × ${n(r.node.gpus, 0)} GPUs`),
        S("Pipelines (replicas) × nodes", "Pipelines (répliques) × nœuds", `${pp.groups} × ${pp.k} = ${pp.groups * pp.k} / ${nodes}`),
        S("Hidden width", "Largeur cachée", `d ≈ ${n(d, 0)}`),
        S("One training step", "Un pas d'entraînement", `${n(w.step_s, 2)} s`),
        S("Activation width sent", "Largeur d'activation envoyée", pp.compressed ? `d × ${P.compression_keep} = ${n(d * P.compression_keep, 0)}` : `d = ${n(d, 0)}`),
        S("Pipeline bubble", "Bulle du pipeline", `${n(((pp.k - 1) / (m + pp.k - 1)) * 100, 1)} % (m = ${m})`),
        S("Needed", "Nécessaire", `${n(mid / 1000, 3)} Tbit/s`),
        provided,
        latency,
      ],
      range: {
        low: mid / 4 / 1000, mid: mid / 1000, high: (mid * 2) / 1000, unit: "Tbit/s",
        note: T("Low: 8-bit activations and full overlap with compute. High: transfers squeezed into a quarter of the step.", "Bas : activations sur 8 bits et recouvrement total avec le calcul. Haut : transferts serrés dans un quart du pas."),
      },
      levers: T("Bigger nodes (fewer stages, smaller bubble), a fleet that is a multiple of the pipeline length, or faster lasers (no compression needed).", "Des nœuds plus gros (moins d'étages, bulle plus petite), une flotte multiple de la longueur du pipeline, ou des lasers plus rapides (plus besoin de compresser)."),
      caveat: T(
        "Maturity: activation compression was measured on models of 178M to 1B parameters only (2026); it is extrapolated here to frontier models. Uncompressed pipelines across sites are routine on the ground.",
        "Maturité : la compression des activations n'a été mesurée que sur des modèles de 178 M à 1 milliard de paramètres (2026) ; elle est extrapolée ici aux modèles de pointe. Les pipelines non compressés entre sites sont courants au sol.",
      ),
      sources: sparseSources,
    };
  }
  if (dp) {
    const t = w.step_s;
    const mid = w.required_gbps_per_node;
    const ringLatency = 2 * (nodes - 1) * lat / 1000; // s per all-reduce, light time only
    return {
      what: T("Bandwidth each node must send to average the gradients with all other nodes at every step, against what its lasers provide.", "Débit que chaque nœud doit envoyer pour moyenner ses gradients avec tous les autres à chaque pas, face à ce que fournissent ses lasers."),
      why: T(
        "In synchronous data-parallel training every node holds the model and processes part of the batch; after each step all gradients are summed (all-reduce) before anyone can go on. That is the whole model, in 16 bits, every few seconds.",
        "En entraînement synchrone data parallel, chaque nœud tient le modèle et traite une part du lot ; après chaque pas, tous les gradients sont additionnés (all-reduce) avant que quiconque reparte. C'est tout le modèle, sur 16 bits, toutes les quelques secondes.",
      ),
      formula: [
        "t_step = 6 × active params × batch / (all GPUs × PFLOPS × MFU)",
        "volume per step = 2(N−1)/N × params × 16 bits",
        `needed = volume / (${n(net.dp_comm_window, 2)} × t_step)   (share of the step the transfer can take)`,
        "ring latency = 2(N−1) × light time",
      ],
      steps: [
        ...common,
        S("GPUs in the whole fleet", "GPU de toute la flotte", n(r.fleet.gpus, 0)),
        S("One training step", "Un pas d'entraînement", `${n(t, 2)} s`),
        S("Volume per node per step", "Volume par nœud et par pas", `${n(w.sync_gbit / 8000, 2)} TB`),
        S("Needed", "Nécessaire", `${n(mid / 1000, 1)} Tbit/s`),
        provided,
        latency,
        S("Light time around the ring", "Temps de lumière sur l'anneau", `${n(ringLatency, 2)} s per step (${n((ringLatency / Math.max(1e-9, t)) * 100, 0)} % of a step, not counted)`),
      ],
      range: {
        low: mid / 4 / 1000, mid: mid / 1000, high: (mid * 2) / 1000, unit: "Tbit/s",
        note: T("Low: 4-bit gradients with error feedback. High: transfer limited to 7 % of the step (less overlap with compute).", "Bas : gradients sur 4 bits avec rétroaction d'erreur. Haut : transfert limité à 7 % du pas (moins de recouvrement avec le calcul)."),
      },
      levers: T("Switch to DiLoCo (far less traffic), fly closer (short-range optics), or fewer, bigger nodes.", "Passer en DiLoCo (beaucoup moins de trafic), voler plus près (optiques courte portée), ou des nœuds moins nombreux et plus gros."),
      caveat: T(`Data parallel on the ground uses ~400 Gbit/s per GPU (Llama 3: 16k H100 on RoCE). ${demonstrated[0]}`, `Au sol, le data parallel utilise ~400 Gbit/s par GPU (Llama 3 : 16 000 H100 en RoCE). ${demonstrated[1]}`),
      sources,
    };
  }
  // Model split across nodes.
  const mid = w.required_gbps_per_node;
  return {
    what: T("Bandwidth each node needs when the model is split across several nodes, against what its lasers provide.", "Débit nécessaire à chaque nœud quand le modèle est découpé entre plusieurs nœuds, face à ce que fournissent ses lasers."),
    why: T(
      "A node too small to hold the model must share layers or experts with others (pipeline, tensor or expert parallelism): activations and expert tokens cross between nodes many times per step. On the ground this runs over the datacenter's scale-out network.",
      "Un nœud trop petit pour tenir le modèle doit partager des couches ou des experts avec d'autres (parallélisme pipeline, tenseur ou experts) : activations et jetons d'experts passent entre nœuds de nombreuses fois par pas. Au sol, cela passe par le réseau scale-out du datacenter.",
    ),
    formula: ["needed = GPUs per node × scale-out bandwidth per GPU", `scale-out per GPU = ${n(net.sync_gbps_per_gpu, 0)} Gbit/s (two thirds of an 800G NIC)`],
    steps: [
      S("Model", "Modèle", `${wl.name}: needs ${n(w.min_gpus_per_replica, 0)} GPUs to hold one copy`),
      S("GPUs per node", "GPU par nœud", n(r.node.gpus, 0)),
      S("Needed", "Nécessaire", `${n(mid / 1000, 1)} Tbit/s`),
      provided,
      latency,
    ],
    range: {
      low: (mid * 0.4) / 1000, mid: mid / 1000, high: (mid * 1.5) / 1000, unit: "Tbit/s",
      note: T("Low: DeepSeek-V3-style expert parallelism with heavy overlap (~200 Gbit/s per GPU over InfiniBand). High: 800 Gbit/s per GPU, a full Rubin-generation NIC.", "Bas : parallélisme d'experts à la DeepSeek-V3, très recouvert (~200 Gbit/s par GPU en InfiniBand). Haut : 800 Gbit/s par GPU, une carte réseau complète de génération Rubin."),
    },
    levers: T("Bigger nodes that each hold a full copy (assemble in orbit), then DiLoCo between them; or the compressed pipeline strategy.", "Des nœuds plus gros qui tiennent chacun une copie complète (assemblés en orbite), puis DiLoCo entre eux ; ou la stratégie pipeline compressé."),
    caveat: demonstrated,
    sources,
  };
}

/** Explanation of one check of an assembled satellite. */
export function explainCheck(c: Check, a: Assembly, r: AssemblyResult): Explanation {
  const cat = catalog;
  const truss = cat.assembly.trusses.find((t) => t.id === a.truss) ?? cat.assembly.trusses[0];
  const launcher = find(cat.launchers, a.launcher);
  const base = { what: c.label as Txt, why: c.detail as Txt, sources: sourcesOf(cat.assembly.sources) };
  const vs = (v: number, d = 2) => `${n(v, d)} ${c.unit}`;
  switch (c.id) {
    case "power_balance":
      return { ...base, formula: ["demand = compute + housekeeping + cable losses + line pumps", "supply = Σ power modules (end of life, eclipse averaged)"],
        steps: [S("Compute", "Calcul", `${n(r.power.compute_kw, 0)} kW`), S("Cable losses", "Pertes des câbles", `${n(r.power.cable_loss_kw, 0)} kW`), S("Line pumps", "Pompes des lignes", `${n(r.power.pump_kw, 1)} kW`), S("Demand", "Demande", vs(c.value, 0)), S("Supply", "Production", vs(c.limit, 0))],
        levers: T("Sized automatically: the builder adds wing area until supply covers demand with 3 % margin.", "Dimensionné tout seul : le constructeur ajoute des ailes jusqu'à couvrir la demande avec 3 % de marge."), };
    case "heat_balance":
      return { ...base, formula: ["heat = every watt used", "rejected = radiator area × faces × (εσT⁴ − absorbed)"],
        steps: [S("Heat", "Chaleur", vs(c.value, 0)), S("Rejected", "Évacuée", vs(c.limit, 0)), S("Radiator temperature", "Température des radiateurs", `${a.radiator_temp_k} K`)],
        levers: T("Sized automatically: radiator segments grow until they reject the heat.", "Dimensionné tout seul : les segments radiateurs grandissent jusqu'à évacuer la chaleur."), };
    case "junction":
      return { ...base, formula: ["T_junction = T_radiator + ΔT(cold plate) + ½ ΔT(line)"],
        steps: [S("Radiators", "Radiateurs", `${a.radiator_temp_k} K`), S("Cold plate", "Plaque froide", `${cat.thermal_loop.chip_to_radiator_dt_k} K`), S("Junction", "Jonction", vs(c.value, 0)), S("Maximum", "Maximum", vs(c.limit, 0))],
        levers: T("Cooler radiators: bigger and heavier.", "Des radiateurs plus froids : plus grands et plus lourds."), };
    case "truss_mode":
      return { ...base,
        formula: ["EI = E × 4A × (w/2)²   (four longerons)", "f₁ ≈ (1/2π) √(K / M_eff)   (Rayleigh, mode shape 1 − cos(πx/2a))", "each half cantilevered from the core, modules as point masses"],
        steps: [S("Truss", "Poutre", `${truss.name}, ${n(r.length_m, 0)} m, ${n(r.truss.kg_per_m, 1)} kg/m`), S("Bending stiffness EI", "Rigidité en flexion EI", `${n(r.truss.ei_n_m2 / 1e9, 2)} GN·m²`), S("Mass on the truss", "Masse sur la poutre", `${n(r.mass.total / 1000, 0)} t`), S("First mode", "Premier mode", `${n(c.value * 1000, 2)} mHz`), S("Floor", "Plancher", `${n(c.limit * 1000, 1)} mHz`)],
        levers: T("Shorter trusses (spread the modules over parallel trusses), heavy modules near the core, or a stiffer truss.", "Des poutres plus courtes (répartir les modules sur des poutres parallèles), les modules lourds près du cœur, ou une poutre plus rigide."), sources: sourcesOf(cat.assembly.sources, "iss_eps") };
    case "solar_wing_count":
      return { ...base, formula: ["wings per module ≤ max_solar_wings (8, the ISS count)"],
        steps: [S("Most-winged module", "Module le plus ailé", vs(c.value, 0)), S("Rule", "Règle", vs(c.limit, 0))],
        levers: T("Sized automatically: a segment that needs more area gets more power segments. Only an older design asking for more wings exceeds it.", "Dimensionné tout seul : un segment qui a besoin de plus de surface reçoit plus de segments énergie. Seul un ancien design qui demande plus d'ailes le dépasse."), sources: sourcesOf("nasa_irosa") };
    case "cross_truss_mode":
      return { ...base,
        formula: ["f₁ ≈ (1/2π) √(K / M_eff)   (Rayleigh, mode shape 1 − cos(πx/2a))", "cross truss cantilevered from the middle, each parallel truss as a point mass at its core"],
        steps: [S("Parallel trusses", "Poutres parallèles", n(r.modules.filter((m) => m.kind === "core").length, 0)), S("First mode", "Premier mode", `${n(c.value * 1000, 2)} mHz`), S("Floor", "Plancher", `${n(c.limit * 1000, 1)} mHz`)],
        levers: T("Fewer, longer trusses (smaller compute modules), a stiffer or deeper cross truss, or several separate satellites flying in formation.", "Moins de poutres, plus longues (modules de calcul plus petits), une poutre transversale plus rigide ou plus profonde, ou plusieurs satellites séparés en formation."), sources: sourcesOf(cat.assembly.sources, "iss_eps") };
    case "wing_mode":
      return { ...base, formula: ["f = f_ref × (L_ref / L)^n   (fitted on ROSA and the ISS wings)"], steps: [S("Softest wing", "Aile la plus souple", vs(c.value, 4)), S("Floor", "Plancher", vs(c.limit, 3))],
        levers: T("Sized automatically: each wing is split into more pairs until it clears the floor, up to 8 solar wings a segment; past that, more power segments.", "Dimensionné tout seul : chaque aile est découpée en plus de paires jusqu'au plancher, jusqu'à 8 ailes solaires par segment ; au-delà, plus de segments énergie."), sources: sourcesOf("nasa_irosa") };
    case "docking_moment":
      return { ...base, formula: ["F = m v² / (2 × 0.15 m)   (attenuator stroke)", "M = F × distance to the centre of mass built so far", "capacity = 2 w × min(yield, Euler buckling over one bay) × A"],
        steps: [S("Worst module", "Module le plus défavorable", r.docking.worst_module ?? "—"), S("Force", "Force", `${n(r.docking.worst_force_n, 0)} N`), S("Moment", "Moment", vs(c.value, 1)), S("Truss capacity", "Capacité de la poutre", vs(c.limit, 1))],
        levers: T("Robotic berthing at 1 cm/s instead of docking at 0.1 m/s (100× less force), or dock heavy modules first.", "Accostage robotisé à 1 cm/s au lieu d'amarrage à 0,1 m/s (100× moins de force), ou amarrer les modules lourds d'abord."), sources: sourcesOf("idss_idd") };
    case "docking_momentum":
      return { ...base, formula: ["H = m v × lever arm to the centre of mass", "capacity = CMGs installed × momentum per CMG"],
        steps: [S("Worst spin", "Pire rotation", vs(c.value, 0)), S("Gyroscopes", "Gyroscopes", `${n(r.cmg_installed, 0)} × ${n(r.cmg_unit_nms, 0)} N·m·s`), S("Capacity", "Capacité", vs(c.limit, 0))],
        levers: T("Gyroscopes are sized automatically for the worst docking.", "Les gyroscopes sont dimensionnés tout seuls pour le pire amarrage."), sources: sourcesOf("honeywell_cmg") };
    case "attitude":
      return { ...base, formula: ["torque = (drag + light pressure) × offset of centre of pressure + gravity gradient", "momentum = torque × quarter orbit × margin", "CMGs = momentum / momentum per CMG"],
        steps: [S("Disturbance torque", "Couple perturbateur", `${n(r.disturbance_torque_n_m, 3)} N·m`), S("Gravity gradient", "Gradient de gravité", `${n(r.gg_torque_n_m, 3)} N·m`), S("CMGs needed", "CMG nécessaires", n(r.cmg_needed, 1)), S("Installed", "Installés", n(r.cmg_installed, 0))],
        levers: T("Fly the truss pointing at the Earth on a dawn-dusk orbit: the gravity gradient then holds it for free.", "Faire voler la poutre pointée vers la Terre en orbite aube-crépuscule : le gradient de gravité la tient alors gratuitement."), sources: sourcesOf("honeywell_cmg") };
    case "reboost":
      return { ...base, formula: ["drag = ½ ρ v² Cd × (wings edge-on + truss)", "thrust = Σ Hall thrusters"],
        steps: [S("Drag", "Traînée", `${n(r.drag_n * 1000, 1)} mN`), S("Thrust", "Poussée", `${n(r.thrust_n * 1000, 0)} mN`), S("Altitude", "Altitude", `${a.altitude_km} km`)],
        levers: T("Sized automatically: the core gets enough thrusters with 10 % margin.", "Dimensionné tout seul : le cœur reçoit assez de propulseurs avec 10 % de marge."), sources: sourcesOf("busek_bht6000") };
    case "module_launch":
      return { ...base, formula: ["each module ≤ launcher payload"], steps: [S("Heaviest module", "Module le plus lourd", vs(c.value, 1)), S(launcher.name, launcher.name, vs(c.limit, 0)), S("Launches in all", "Lancements au total", n(r.launch.launches, 0))],
        levers: T("The builder picks the biggest compute module that still fits one launch.", "Le constructeur choisit le plus gros module de calcul qui tient encore dans un lancement."), sources: sourcesOf(launcher.sources) };
    case "module_length":
      return { ...base, formula: ["stowed length ≤ fairing height"], steps: [S("Longest module", "Module le plus long", vs(c.value, 1)), S("Fairing", "Coiffe", vs(c.limit, 1))],
        levers: T("Fewer GPUs per compute module (racks lie radially).", "Moins de GPU par module de calcul (les baies sont couchées)."), sources: sourcesOf(launcher.sources) };
    case "station_mass":
      return { ...base, formula: ["ratio = assembled mass / 420 t (ISS)"], steps: [S("Truss and modules", "Poutre et modules", vs(c.value, 0)), S("ISS", "ISS", vs(c.limit, 0))],
        levers: T("A heritage limit: past it, assembly at this scale has never been done.", "Une limite d'expérience : au-delà, un assemblage de cette taille n'a jamais été fait."), sources: sourcesOf("celestrak_iss") };
    case "station_span":
      return { ...base, formula: ["span = longest dimension (truss length, parallel trusses or wings)"], steps: [S("Span", "Envergure", vs(c.value, 0)), S("Limit", "Limite", vs(c.limit, 0))],
        levers: T("More parallel trusses, or several assembled satellites linked by laser.", "Plus de poutres parallèles, ou plusieurs satellites assemblés reliés par laser."), };
    case "station_debris":
      return { ...base, formula: ["d_lethal = ∛(6 · 2·40 J/g · M / v² / (π ρ))", "losses = flux≥1cm(altitude) × d_lethal^-1.5 × area"], steps: [S("Modules lost per year", "Modules perdus par an", vs(c.value, 3)), S("Replacement capacity", "Capacité de remplacement", vs(c.limit, 0))],
        levers: T("Fly below ~600 km, heavier modules, or more replacement flights.", "Voler sous ~600 km, des modules plus lourds, ou plus de vols de remplacement."), sources: sourcesOf("nasa_breakup_40jg", "nasa_ordem_32") };
    default:
      return { ...base, formula: [], steps: [S("Value", "Valeur", vs(c.value)), S("Limit", "Limite", vs(c.limit))], levers: T("", "") };
  }
}

/** The training run of the Orbit tab: time, and what it depends on. */
export function explainTraining(sc: Scenario, r: ScenarioResult, days: number | null, gpus = r.fleet.gpus): Explanation {
  const cat = catalog;
  const wl = find(cat.models, sc.workload);
  const gpu = find(cat.gpus, sc.satellite.gpu);
  const pf = trainPflopsPerGpu(gpu, wl);
  const w = r.workload;
  const ideal = w.flops / (gpus * pf * 1e15 * wl.mfu * cat.economics.availability) / 86400;
  return {
    what: T("Days to train the chosen model with every group of this orbit.", "Jours pour entraîner le modèle choisi avec tous les groupes de cette orbite."),
    why: T("Training cost is fixed by the model; the fleet's useful compute sets the time.", "Le coût d'entraînement est fixé par le modèle ; le calcul utile de la flotte fixe la durée."),
    formula: ["FLOPs = 6 × active params × tokens", "rate = GPUs × PFLOPS × MFU × scale factor × DiLoCo factor × link factor × radiation goodput × availability", "scale factor = 1 − 0.03 × log₂(synchronous GPUs / 6,144), within 0.6-1.1", "days = FLOPs / rate / 86,400"],
    steps: [
      S("Model", "Modèle", `${wl.name}, ${n(wl.tokens_t, 0)}T tokens`),
      S("Training FLOPs", "FLOP d'entraînement", `${n(w.flops / 1e27, 2)} × 10²⁷`),
      S("GPUs", "GPU", `${n(gpus, 0)} × ${n(pf, 1)} PFLOPS`),
      S("MFU scale factor (synchronous group size)", "Facteur d'échelle du MFU (taille du groupe synchrone)", `× ${n(w.mfu_scale, 2)}`),
      S("Days with perfect links and no radiation", "Jours avec liens parfaits et sans radiations", n(ideal, 0)),
      S("Efficiency kept", "Efficacité conservée", days === null ? "—" : `${n((ideal / days) * 100, 0)} %`),
      S("Days", "Jours", days === null ? "—" : n(days, 0)),
    ],
    range: days === null ? undefined : {
      low: days * 0.75, mid: days, high: days * 1.75, unit: "days",
      note: T("MFU 0.4 (best-tuned runs, NVIDIA 2026) to 0.17 (NVIDIA fleet average, the likely level of a first run in orbit); the engine uses 0.3.", "MFU de 0,4 (meilleurs entraînements, NVIDIA 2026) à 0,17 (moyenne du parc NVIDIA, le niveau probable d'un premier entraînement en orbite) ; le moteur prend 0,3."),
    },
    levers: T("More GPUs, fewer and bigger replicas, more laser bandwidth, lower orbit.", "Plus de GPU, des répliques moins nombreuses et plus grosses, plus de débit laser, une orbite plus basse."),
    sources: sourcesOf("nvidia_tfu", "solar_open", "llama3", "megascale", wl.sources as string[] | undefined),
  };
}
