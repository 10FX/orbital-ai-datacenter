// English dictionary. fr.ts must have the same shape (checked by TypeScript).
import type { NoteFacts } from "../components/pareto";
import { busd, fmt } from "../format";

// The optimiser notes read every number from the published JSON (point 6: nothing typed by hand).
const span = (xs: number[]): [number, number] => [Math.min(...xs), Math.max(...xs)];
const mwSpan = ([a, b]: [number, number]) => (Math.abs(a - b) < 0.5 ? fmt(a, 0) : `${fmt(a, 0)}–${fmt(b, 0)}`);
const nodesOf = (p: { nodes: number }) => (p.nodes === 1 ? "one" : fmt(p.nodes, 0));
const capital = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
const DEADLINES_EN: [number, string][] = [[365, "for a year"], [180, "for six months"], [100, "for 100 days"], [60, "for two months"]];
const bSpan = ([a, b]: [number, number]) => (Math.abs(a - b) < 0.05e9 ? `$${fmt(a / 1e9, 1)} B` : `$${fmt(a / 1e9, 1)}–${fmt(b / 1e9, 1)} B`);
const en = {
  meta: {
    landingTitle: "Orbital · AI data centers in space",
    labTitle: "Simulator · Orbital",
  },
  common: {
    github: "GitHub",
    openSimulator: "Open simulator",
    openTheSimulator: "Open the simulator",
    sourceOnGithub: "Source on GitHub",
    switchLang: "Lire en français",
  },
  nav: { findings: "Findings", method: "Method", optimiser: "Rankings", home: "Orbital, home" },
  hero: {
    pill: "Open-source simulator · today's hardware",
    title1: "The AI data center,",
    title2: "in orbit.",
    lede: "On the ground, AI is running out of power. In orbit, the sun never sets. This simulator works out how to build the most efficient AI compute in space, from real hardware and first-order physics, and where physics says stop.",
    readFindings: "Read the findings",
    strip: ["launched per kW of compute", "the biggest practical satellite", "the biggest assembled satellite physics allows", "to train a GPT-6-class model in orbit"],
    days: "days",
  },
  problem: {
    kicker: "The question",
    lead1: "Frontier AI now needs ",
    leadEm: "gigawatts",
    lead2: ". On Earth that means new power plants, new grids and years of permits. ",
    leadDim: "In a dawn-dusk orbit, a solar panel sees the sun almost all the time, and the cold of space takes the heat away. So why not put the data center up there?",
    cards: [
      ["Every kilogram flies on a rocket.", "Mass per kilowatt decides the launch bill, so every block is weighed: chips, wings, radiators, batteries, structure."],
      ["Heat can only leave as light.", "With no air, radiators must glow it away. Their area grows with power, and so does their mass."],
      ["Big things get floppy.", "Huge wings and radiators vibrate, get hit by debris and must be assembled in orbit, while the radiation belts crash the chips. That is where the walls are."],
    ] as [string, string][],
  },
  findings: {
    kicker: "What the model finds",
    title1: "Four answers,",
    title2: "computed, not guessed.",
    f1Kicker: "One satellite",
    f1Title: "A satellite tops out near ",
    f1Alt: "3D model of a 100 kW AI satellite with two solar wings",
    f1Caption: "Reference satellite, 100 kW, drawn at real scale.",
    f1Body: (kg: string, pct: string) =>
      `Past that size even eight solar wings, as many as the ISS flies, sway slower than the ISS wings (0.06 Hz), the softest large wings ever flown; then a Falcon 9 can no longer lift it. Carrying more wing than has ever flown is only flagged: never done is not impossible. A good design launches about **${kg} kg per kilowatt** of compute, and ${pct} % of that is wings and radiators.`,
    f2Kicker: "A swarm of small satellites",
    f2Title: "Small satellites can’t train a frontier model together.",
    f2VizTitle: "Laser bandwidth per satellite, synchronous training of a GPT-6-class model",
    needed: "Needed",
    available: "Available",
    short: "× short",
    f2Body: (n: string, need: string, have: string) =>
      `A GPT-6-class model (8T parameters, mixture of experts) does not fit in one satellite, so ${n} satellites must swap gradients at every step. That needs **${need} Tbit/s** per satellite. Today’s laser terminals carry ${have}.`,
    f3Kicker: "A satellite assembled in orbit",
    f3Title1: "Assembled satellites scale to ",
    f3Title2: ", then physics says stop.",
    f3VizTitle: "Where a satellite assembled from 100 kW modules hits each wall",
    walls: { station_mass: "ISS-scale assembly", radiation_restarts: "Radiation restarts", station_debris: "Debris losses", station_span: "Structural rigidity" } as Record<string, string>,
    f3Alt: "3D model of a 100 MW satellite assembled from docked modules",
    f3Body: (iss: string, high: string, radHigh: string, low: string, radLow: string, span: string) =>
      `Assembling it in orbit from self-contained modules goes much further. Past **${iss} MW** it outweighs the ISS, the most we have ever assembled. Then radiation decides: at ${high} km, protons crash a GPU so often that one synchronous satellite stops gaining compute near **${radHigh} MW**. Fly it at ${low} km and that wall moves to ~${radLow} MW, about where a sheet ${span} m wide can no longer hold its shape.`,
  },
  answer: {
    kicker: "The answer",
    title1: (n: number, mw: string) => `${n} assembled satellites of ${mw}\u00a0MW,`,
    title2: "trained with DiLoCo.",
    lede: (alt: string, km: string, parts: string) =>
      `Each one holds a full copy of the model and flies low, at ${alt} km, where radiation rarely crashes the chips, about ${km} km from the next. They only sync now and then, so ordinary lasers are enough. ${parts}`,
    /** What the parts of the pick are, by readiness (catalog.rules.readiness), with the not-yet-flown ones named. */
    parts: (mode: "flown" | "announced" | "prospective", names: string) =>
      mode === "flown"
        ? "Every part has flown; only the size goes past the ISS, which is experience, not physics."
        : mode === "announced"
          ? `Every part has flown or is announced for space, but some have not flown yet (${names}); beyond that, only the size goes past the ISS, which is experience, not physics.`
          : `Some parts exist only on the ground or in studies (${names}): this design is an extrapolation.`,
    alt: "An assembled AI satellite in orbit above the Earth",
    stats: ["to train a GPT-6-class model", "GPUs in orbit", "over the fleet’s life", "the cost per MW of a ground data center"],
    explore: "Explore this design",
    allDesigns: "See all optimal designs",
  },
  method: {
    kicker: "Method",
    title1: "Built to be checked.",
    title2: "Every number, open.",
    items: (parts: number) =>
      [
        ["Real hardware", `${parts} catalogued parts and models, from GPUs and solar cells to laser terminals, launchers and the models to train. Every figure carries its source.`],
        ["First-order physics", "Power, heat, structure, orbit, debris, radiation, links and launch, each checked against a hard limit or against what has flown."],
        ["Twin engines", "A Python engine and a TypeScript one run the same model and must agree to one part in a million, checked on every commit."],
        ["Two searches", "In the browser, a grid tries every combination of catalogue parts for each way to fly a cluster. Offline, an NSGA-II optimiser keeps only the designs no other beats on cost, time and margin."],
      ] as [string, string][],
  },
  closing: { title1: "Design your own", title2: "orbital data center.", source: "View the source" },
  footer: "Open source, MIT licence. A first-order model: estimates, not engineering sign-off.",

  lab: {
    back: "Back to the story",
    tabSatellite: "Satellite",
    tabStation: "Station",
    tabOrbit: "Orbit",
    tabOptimiser: "Rankings",
    showPanels: "Show panels",
    hidePanels: "Hide panels",
    noglTitle: "3D view unavailable",
    noglBody: "This browser has WebGL turned off, so the 3D views cannot be drawn. Every number in the panels still works.",
  },
  config: {
    startFrom: "Start from",
    custom: "Your own design. Change anything below; the link in the address bar keeps it.",
    modified: "(modified)",
    design: "Design",
    compute: "Compute",
    gpu: "GPU",
    gpusPerSat: "GPUs per satellite",
    gpuHint: (kw: string, per: string, kg: string) => `${kw} of compute. ${per} kW and ~${kg} kg per GPU at rack level.`,
    shielding: "Shielding per GPU",
    power: "Power",
    wings: (n: number) => `${n} wings`,
    solarCells: "Solar cells",
    solarWings: "Solar wings",
    wingsHint: "More, shorter wings are stiffer: the first vibration mode goes about as 1/L.",
    battery: "Battery",
    eclipseLoad: "Load kept in eclipse",
    thermal: "Thermal",
    radiators: "Radiators",
    radTemp: "Radiator temperature",
    radHint: (dt: number, max: number) => `Emitted flux goes as T⁴. Chips run about ${dt} K hotter, ${max} K at most.`,
    links: "Links & propulsion",
    laser: "Laser terminal",
    terminals: "Terminals",
    islHint: (gbps: string, range: number, trl: number) => `${gbps} Gbit/s per node, range ~${range} km, TRL ${trl}.`,
    thruster: "Thruster",
    thrusters: "Thrusters",
    extraDv: "Extra Δv",
    dvHint: "Deorbit and collision avoidance.",
    orbitLaunch: "Orbit & launch",
    orbit: "Orbit",
    sso: "Sun-synchronous, dawn-dusk",
    inclined: "Inclined (eclipse every orbit)",
    altitude: "Altitude",
    beta: "Worst-case β angle",
    betaHint: "Dawn-dusk orbits keep the sun 60–90° from the orbit plane. Below ~67°, short seasonal eclipses appear.",
    inclination: "Inclination",
    lifetime: "Lifetime",
    yr: "yr",
    launcher: "Launcher",
    node: "Node",
    nodeType: "Node type",
    single: "Single satellite",
    stationOpt: "Assembled from docked modules",
    satellite: "Satellite",
    stationSum: (cells: string) => `Assembled · ${cells} modules`,
    cells: "Modules",
    cellsHint: "Each module is the design above, docked into a flat sheet with its own power and radiators.",
    fleet: "Fleet",
    nodes: (n: number) => `${n} node${n > 1 ? "s" : ""}`,
    layout: "Layout",
    walker: "Walker constellation",
    cluster: "Formation cluster",
    planes: "Planes",
    perPlane: "Nodes per plane",
    phasing: "Phasing F",
    nodesLabel: "Nodes",
    spacing: "Spacing",
    work: "Training & budget",
    workload: "Workload",
    sync: "Training sync",
    diloco: "DiLoCo (low communication)",
    sparseloco: "SparseLoCo (3 % of gradients, 2 bits)",
    pipeline: "Model split, compressed pipeline",
    syncDp: "Synchronous data-parallel",
    budget: "Budget",
    budgetUnit: "B$",
    deploy: "Deployment window",
    foot1: "Every component figure comes from ",
    foot2: ", with its source. Values marked “approx.” are estimates.",
  },
  results: {
    notFeasible: "Not feasible",
    beyond: "Beyond anything flown",
    near: "Feasible, near a limit",
    feasible: "Feasible",
    missionSplit: (m: string, g: string) => `To train ${m}, one copy of the model needs ${g} GPUs: fly several of these together on the Orbit page.`,
    missionFleetDays: (m: string, n: string, d: string) => `A fleet of ${n} of these would train ${m} in ${d} days.`,
    missionDays: (m: string, d: string) => `On its own, it would train ${m} in ${d} days.`,
    missionNo: (m: string) => `On its own, it cannot train ${m}: see the Orbit page to fly several together.`,
    missionOutlasts: (w: string) => ` That is longer than the fleet lives: all its nodes are up together for only ${w} days.`,
    blockedBy: "Blocked by ",
    closest: "Closest: ",
    timesLimit: (x: string) => `${x}× the limit`,
    pastHeritage: (x: string) => `${x}× past heritage`,
    pctLimit: (p: number) => `${p} % of the limit`,
    firstWall1: "Scaled up, the first wall is ",
    firstWall2: (p: string) => ` at ${p}.`,
    perStation: "per satellite",
    ofCompute: "of compute",
    across: (m: string) => `${m} m across`,
    launchMass: "launch mass",
    kgPerKw: "kg per kW",
    vsGround: "cost per working MW vs ground",
    tabMass: "Mass",
    tabLimits: "Limits",
    tabGrowth: "Growth",
    tabFleet: "Fleet",
    tabStation: "Station",
    massIntro: (m: string, station: boolean) => `Where the ${m} of each ${station ? "module" : "satellite"} goes. Hover a line to find it in 3D.`,
    solarWings: "solar wings",
    radiators: "radiators",
    stowed: "stowed",
    fp8: "FP8 dense",
    heat: "heat rejected",
    lasers: "laser links",
    massNote: (n: number, launcher: string, binding: string, ecl: string, per: string, bat: string, dv: string) =>
      `${n} per ${launcher} launch (${binding === "mass" ? "mass" : "volume"}-limited). Eclipse ${ecl} of ${per} min, battery ${bat} kWh, Δv ${dv} m/s.`,
    details: "Details",
    limitsIntro: "Every physical check, tightest first. The tick marks the limit. Click a line for the full calculation.",
    heritage: "heritage",
    approx: "approx.",
    growthIntro: (unit: string) => `Keep adding ${unit}: the power at which each wall stops this design. Log scale.`,
    unitCells: "modules",
    unitGpus: "GPUs",
    never: "never",
    neverBinds: "Never binds in the explored range",
    firstWallNote: (label: string, p: string, size: string, unit: string) => `First wall: ${label} at ${p} (${size} ${unit}).`,
    noWall: "No wall in the explored range.",
    nodes: (n: number) => `${n} node${n > 1 ? "s" : ""}`,
    gpus: "GPUs",
    inOrbit: "in orbit",
    launches: "launches",
    lifetimeCost: "lifetime cost",
    mfu: "effective MFU",
    timeToTrain: "Time to train",
    tokensServed: "Tokens served",
    days: "days",
    fitNote: (min: string, fits: boolean, gpus: string) =>
      `Needs at least ${min} GPUs per model copy, which ${fits ? "fits" : "does not fit"} in one node of ${gpus}.`,
    linksNote: (need: string, have: string) => ` Links: ${need} Tbit/s needed per node, ${have} available.`,
    foot1: "First-order model, see ",
    foot2: ". Cost per MW over 20 years, against ~265 M$/MW on the ground (BCG 2026).",
  },
  views: {
    scaleGrid: (s: string) => `Scale grid (${s})`,
    stationCaption: (cells: string, span: string, km2: string, t: string) => `${cells} modules docked in a sheet of ${span} m × ${span} m (${km2} km²), ${t} t.`,
    stationDrawn: (z: string, y: string, span: string) => `Drawn as real satellites side by side, wings and radiators clear of each other: ${z} m × ${y} m. The engine's ${span} m assumes the arrays tile without gaps. The modules nearest the camera show every part.`,
    stationNote: (alt: string) => `Dashed outline: ISS footprint. Earth drawn at its true size from ${alt} km.`,
    realScale: "Real scale.",
    satCaption: (wl: string, ww: string, n: number, rl: string, rw: string, racks: number) =>
      ` Wings ${wl} m × ${ww} m (${n}), radiators ${rl} m × ${rw} m, ${racks} rack${racks > 1 ? "s" : ""}.`,
    satNote: (alt: string) => `Every part at its real size: NVL72 racks with 1U trays, ISS-type battery units and radiator panels, roll-out wings, carbon argon tanks, Hall thrusters, laser terminals. Cutaway shows a pulled tray with 4 GPUs and a 1.8 m astronaut. Sun from +X, Earth below at its true size from ${alt} km. Hover a part for its mass and volume.`,
    rackNote: (ratio: string) => `Racks are drawn at ground NVL72 size; the engine budgets the catalogue's packed volume, ${ratio}× smaller for this GPU.`,
    issFootprint: "ISS footprint (109 m × 73 m)",
    stowedL: "L stowed",
    rack: (i: number, n: number) => `rack ${i}/${n}`,
    bus: (dims: string) => `bus ${dims} m, MLI blanket`,
    wing: (i: number, n: number, dims: string, hz: string) => `wing ${i}/${n}: ${dims} m, first mode ${hz} Hz`,
    panel: (i: number, n: number, dims: string, k: string) => `panel ${i}/${n}: ${dims} m at ${k} K`,
    manifold: "pumped coolant manifold",
    harness: "power harness: wings → PMAD → racks",
    recenter: "Recenter",
    argon: "argon",
    islTotal: (n: number, name: string, gbps: string) => `${n} × ${name}, ${gbps} Gbit/s total`,
    hall: (n: number) => `${n} Hall thrusters`,
    time: "Time",
    globeHead: (n: string, station: boolean, many: boolean) => `${n} ${station ? "assembled satellite" : "satellite"}${many ? "s" : ""}`,
    globeAt: (alt: string, sso: boolean, inc: string, per: string) =>
      ` at ${alt} km, ${sso ? "dawn-dusk sun-synchronous" : "inclined"} (${inc}°), period ${per} min.`,
    formation: (n: string, km: string) => `Formation of ${n} nodes ${km} km apart (looks like one dot at this scale).`,
    single: "A single node, so no inter-satellite links are needed.",
    planes: (p: number, per: number, km: string) => `${p} plane${p === 1 ? "" : "s"} × ${per}, nearest neighbour ${km} km.`,
    links1: "Links are ",
    linksOk: "sufficient",
    linksBad: "the bottleneck",
    links2: " for the workload.",
    showing: (a: number, b: number) => ` Showing ${a} of ${b}.`,
    sunNote: " Sun at +X. Red dots are in Earth's shadow.",
  },
  pareto: {
    loading: "Loading the optimiser results…",
    kicker: "Optimiser",
    title: "The best designs, found by search.",
    intro: (algo: string, evals: string, budget: string, years: number, parts: string) =>
      `${algo} explored ${evals} architectures (single-launch or assembled satellite, GPU, module size, wings, radiators, lasers, power electronics, thrusters, launcher, altitude, radiation shielding, orbit, node count, layout, DiLoCo or synchronous). Each dot is a design no other design beats on cost, training time and margin to the physical walls at once. Budget ≤ ${budget}, deployment ≤ ${years} years, parts: ${parts}.`,
    heritage: "Within heritage",
    beyond: "Beyond heritage",
    xAxis: "Days to train (log)",
    yAxis: "Total cost over 5 years (log)",
    frontTitle: "What the front says",
    heritageNotes: (f: NoteFacts) => {
      const s = f.study;
      const counts = DEADLINES_EN.map(([d, w]) => [s.pick(d), w] as const).filter(([p]) => p).map(([p, w]) => `${fmt(p!.nodes, 0)} ${w}`);
      const iss = s.radiators.length === 1 && s.radiators[0] === "iss_heritage";
      return [
        `Every winning design is a set of **assembled satellites of ${mwSpan(s.nodeMw)} MW**, each holding a full copy of the model and synced with DiLoCo. The deadline sets how many: ${counts.join(", ")}. Each module carries at most ${f.wings} wings, as many as the ISS, and every pick keeps ${f.eolPct} % of its GPUs alive after ${f.lifeYears} years: radiators at ~${fmt(s.radK[0], 0)}–${fmt(s.radK[1], 0)} K, plus a few percent of spare GPUs.${iss ? " The radiators are ISS-style deployable panels: panels bolted on the bus walls are far too small at this scale." : ""}`,
        `${s.satellitesOnFront ? "" : "**No single-launch satellite makes the front.** "}The ${f.workload} model needs ~${fmt(f.engine.minGpus, 0)} Rubin GPUs (~${fmt(f.engine.copyMw, 1)} MW) per copy; a satellite that big needs more wing area than the ISS, and splitting the model across small satellites needs ~${fmt(f.engine.laserGap, 0)}× the laser bandwidth available.`,
        `**Radiation pulls every design down to ~${fmt(s.altKm[0], 0)}–${fmt(s.altKm[1], 0)} km**: trapped protons crash a GPU or its host every few days and each crash rolls the whole synchronous group back to its last checkpoint (${fmt(f.engine.wasteHigh * 100, 0)} % of the time lost at ${f.engine.highKm} km for a ${fmt(f.engine.stationMw, 0)} MW satellite, ${fmt(f.engine.wasteLow * 100, 0)} % at ${f.engine.lowKm} km).`,
        `Cost per MW hardly changes along the front (~${bSpan(s.usdPerMw)} per MW over 20 years, ~${fmt(s.usdPerMw[1] / f.groundUsdPerMw, 0)}× a ground datacenter). The architecture decides what is feasible and how fast, not the unit cost.`,
      ];
    },
    beyondNotes: (f: NoteFacts) => {
      const s = f.study;
      const b = s.biggest;
      const picks = [...DEADLINES_EN].reverse().map(([d, label]) => [s.pick(d), label] as const).filter(([p]) => p);
      const first = picks[0];
      const rest = picks.slice(1).map(([p, label]) => `${label} ${nodesOf(p!)} of ${fmt(p!.node_mw, 0)} MW`);
      return [
        `Once size past the ISS is a marker rather than a wall, ${b ? `a single assembled satellite reaches ~${fmt(b.node_mw, 0)} MW (a run in ~${fmt(b.train_days, 0)} days), where ${f.biggestLimit.toLowerCase()} stops it. ` : ""}${first ? `${capital(first[1])} **${nodesOf(first[0]!)} of ${fmt(first[0]!.node_mw, 0)} MW${first[0]!.nodes > 1 ? " with DiLoCo" : ""}** ${first[0]!.nodes > 1 ? "are" : "is"} cheapest${rest.length ? `; ${rest.join(", ")}` : ""}.` : ""}`,
        "A swarm of small satellites, each holding a copy, costs more because DiLoCo degrades with dozens of replicas. Whether an uncorrectable HBM error crashes the job is the other deciding assumption: if not, a single assembled satellite can grow much larger.",
      ];
    },
    flownNotes: (f: NoteFacts) => {
      const s = f.study;
      const fast = s.fastest;
      const year = f.flownBoth.map((x) => x.pick(365)).filter((p): p is NonNullable<typeof p> => !!p);
      const ann = f.announced?.pick(365);
      const mine = s.pick(365);
      const nodes = span(year.map((p) => p.nodes));
      const mw = span(year.map((p) => p.node_mw));
      return [
        `With flown parts only, ${f.gpuName ? `every GPU is an **${f.gpuName}**, the only data-centre chip on sale that has already run in orbit (one GPU on Starcloud-1)` : "the GPUs are those that have already run in orbit"}. ${fast.train_days > 180 ? "No run within the budget ends in six months: " : ""}the fastest takes ~${fmt(fast.train_days, 0)} days (${fmt(fast.nodes, 0)} assembled satellite${fast.nodes > 1 ? "s" : ""} of ~${fmt(fast.node_mw, 0)} MW, ${busd(fast.cost_busd, 0)}).${year.length ? ` For a year, **${nodes[0] === nodes[1] ? fmt(nodes[0], 0) : `${fmt(nodes[0], 0)} to ${fmt(nodes[1], 0)}`} assembled satellites of ${mwSpan(mw)} MW** at ~${fmt(s.altKm[0], 0)} km cost ~${busd(year[0].cost_busd, 0)}${ann && mine ? `, ${fmt(mine.cost_busd / ann.cost_busd, 0)} times the same deadline with announced parts, for ${fmt(mine.fleet_mw / ann.fleet_mw, 0)} times the megawatts` : ""}.` : ""}`,
        `Every other part has flown too: III-V cells on roll-out wings, ISS-style radiators, the 100 V bus of large telecom satellites and xenon Hall thrusters. Cost per MW over 20 years is ~${bSpan(s.usdPerMw)}${f.announced ? `, ${fmt(s.usdPerMw[1] / f.announced.usdPerMw[1], 1)} times the announced designs` : ""}. Only the size of each assembled satellite is new.`,
      ];
    },
    edges: "Model edges: radiation uses static AP8/AE8 belts and error rates measured on a Google TPU, without solar flares; cosmic-ray latch-up and GPU deaths (3-12 %/yr) are estimates, never measured in orbit; radiators stop at 363 K where the GPU junction reaches 105 °C; in-orbit assembly has no cost beyond 12 % of extra structure.",
    selected: "Selected design",
    designTitle: (n: number, mw: string, station: boolean) =>
      `${n} × ${mw} MW ${station ? "assembled satellite" : "satellite"}${n > 1 ? "s" : ""}`,
    dayShort: "d",
    toTrain: "to train",
    total5: "total, 5 years",
    perNode: (m: string) => `per node, ${m} m`,
    efficiency: "compute efficiency",
    launches: (y: string) => `launches, ${y} yr`,
    closestWall: (l: string, p: string) => `Closest wall: ${l} at ${p} %.`,
    beyondOn: (l: string) => ` Beyond heritage on: ${l}.`,
    within: " Within everything flown so far.",
    runCost: (c: string) => ` One training run uses ${c} of the fleet's 5-year cost.`,
    open: "Open this design in the simulator",
    picks: "Recommended picks",
    robustTitle: "Under uncertainty",
    robustDraws: (n: number, th: string) => `${n} shared draws · robust = cheapest at ≥ ${th} %`,
    robustCentral: (days: number, s: string) => `≤ ${days} days: the recommended pick succeeds in ${s} % of draws`,
    robustLine: (n: number, mw: string, s: string, c: string) => `Robust: ${n} × ${mw} MW · ${s} % · ${c}`,
    robustNone: (best: string) => `No robust pick: best ${best} % of draws`,
    robustNote: "Success = feasible and done in time under the documented ranges (MODEL.md §24–25). It is not a probability that the project succeeds.",
    pickLine: (n: number, mw: string, type: string, d: string, c: string) => `${n} × ${mw} MW ${type}${n > 1 ? "s" : ""} · ${d} days · ${c}`,
    stationWord: "assembled satellite",
    satelliteWord: "satellite",
    convergence: "Convergence (hypervolume)",
    gen: (g: number) => `gen ${g}`,
    algoNote: (pop: number, gens: number, seeds: number) =>
      `Population ${pop}, ${gens} generations, ${seeds} seeds, then each pick polished by a single-objective GA. Regenerate with `,
    optimisedName: (n: number, mw: string, type: string) => `Optimised: ${n} × ${mw} MW ${type}${n > 1 ? "s" : ""}`,
    optimisedDesc: (arch: string, d: string, c: string) => `${arch}. Found by the NSGA-II optimiser: ${d} days to train, ${c}.`,
  },
};

export default en;
export type Dict = typeof en;
