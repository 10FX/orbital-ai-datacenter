# Orbital AI Datacenter Simulator

**Live demo: [orbital-ai-datacenter.vercel.app](https://orbital-ai-datacenter.vercel.app)**

**How big can an AI datacenter in orbit get before physics says no?**

An interactive simulator to design satellites, in-orbit-assembled stations and constellations for AI training and inference, with today's hardware (NVIDIA Rubin, roll-out solar wings, two-sided radiators, laser links, Starship and Falcon 9). Change a block, and the budgets (power, heat, mass, stowed volume, deployed area, FLOPS, bandwidth, cost) and the list of physical limits update instantly, in 3D, at real scale.

![AI1-class 150 kW satellite at real scale, Earth below at its true size from 600 km](docs/img/satellite.png)

*[Version française plus bas](#en-français).*

## What it shows

| Question | Answer from the model | Where |
| --- | --- | --- |
| Mass per kW of compute | ~40 kg/kW, ~160 L/kW stowed, ~6 m²/kW deployed | Satellite budget |
| What limits one satellite? | Not the launcher: the **stiffness of the solar wings**, around 200 kW with two wings | Growth walls |
| Biggest satellite on one Starship | ~2.3 MW fits in 100 t, but needs ~14,000 m² of wings (4–5× the ISS) | Preset "Biggest single satellite" |
| Biggest assembled station | ~9 MW (ISS-class assembly), ~25 MW (debris), ~110 MW (rigidity at ~800 m) | Preset "Assembled station, 100 MW" |
| Training a 10T MoE across small satellites | Impossible: needs ~44 Tbit/s per satellite, lasers give ~0.4 | Preset "Constellation of 200 small satellites" |
| Best architecture (NSGA-II over 18 design variables) | Within ISS heritage: **2–10 assembled stations of 6–9 MW**, each holding a full replica, synced with DiLoCo. 10T MoE in 60 days for ~$6.3 B (5 × 8 MW), in 30 days for ~$13 B (10 × 8.5 MW). Beyond heritage: one big station (36 MW for 60 days) | Tab "Optimiser" |

| Station of 1,000 docked cells (100 MW) | 200 satellites on the globe, laser links in red: the bottleneck |
| --- | --- |
| ![Station](docs/img/station.png) | ![Constellation](docs/img/globe.png) |

## Features

- **Modular satellite configurator**: GPUs (Rubin, Blackwell Ultra), solar cells, number of wings, radiator type and temperature, battery, laser terminals, Hall thrusters, orbit, launcher, lifetime.
- **Budgets** for every block: mass, stowed volume, deployed area, power, heat, PFLOPS, link bandwidth, cost (hardware, launch, operations) and cost per MW compared with a ground datacenter.
- **Physical limits**, sorted from the most constraining, each with its physics and an "approx." tag when the input is an estimate: launcher mass and fairing volume, wing stiffness, deployed area vs. ISS heritage, GPU junction temperature, propellant, untrackable debris, laser bandwidth and range, model fit in HBM, launch cadence, budget, station span and assembly experience.
- **Growth walls**: the engine grows the design (GPUs per satellite, or cells per station) and finds by bisection where each limit binds. This is the "what stops you first" chart.
- **3D at real scale**: racks, wings, radiators, battery, tanks, terminals and thrusters sized from the budgets, a 1.8 m astronaut and the ISS footprint for scale. Flight-hardware look (solar cells, MLI, radiator tubes, rack LEDs, Hall thruster plumes) and the Earth below at the angular size it has from the chosen altitude. Station view as a sun-facing sheet of docked cells.
- **Constellation on the globe**: Walker constellations or formation clusters, sun-synchronous dawn-dusk or inclined orbits, Earth with city lights, clouds, ocean glint and a sunlit atmosphere, satellites moving in accelerated real time and dimming in Earth's shadow, pulsing laser links coloured by whether they carry the workload, bloom and filmic tone mapping (dropped automatically on slow devices).
- **Workloads**: train a 10T or 100T MoE, or serve a 10T MoE; synchronous vs. DiLoCo training; training time and tokens per second.
- **Constellation optimiser** (pymoo NSGA-II): searches whole architectures (satellite or assembled station, GPU, cell size, wings, radiators, lasers, launcher, altitude, orbit, number of nodes, layout, DiLoCo or synchronous) for the Pareto front of cost, training time and margin to the physical walls, with and without the "heritage" limits. Each target (≤ 30, 60, 100, 180 days) is then polished by a single-objective GA. Every design on the front opens in the 3D simulator in one click.
- **Shareable designs**: the whole scenario lives in the URL.

## How it is built

```
data/            catalog.json (every component figure + sources + approx flags), presets.json, reference_results.json
web/             Vite + React + TypeScript + three.js / React Three Fiber app
  src/engine/    TypeScript physics engine (orbit, satellite, scenario, growth walls)
engine/          Python twin of the engine: CLI, CZML export for CesiumJS, NSGA-II constellation optimiser (pymoo)
docs/MODEL.md    the equations, assumptions and known simplifications
```

- **One source of truth.** All numbers live in [`data/catalog.json`](data/catalog.json), with their sources (NVIDIA, Supermicro, NASA, Tesat, Busek, EnerSys, Turyshev, Google Suncatcher, BCG, ESA) and an `approx` list per item.
- **Two engines, one model.** The browser needs instant feedback (TypeScript); studies and batch runs are easier in Python. Both implement [the same equations](docs/MODEL.md); `orbitalsim reference` writes the Python results, and the TypeScript test suite checks it matches them to 6 decimals on every preset.
- **Tested against the research.** The Python tests assert the published orders of magnitude: ~40 kg/kW, ~1 m² of radiator per kW at 350 K, ~1.35 kW of array per kW of compute, mass-limited launchers, the ~200 kW / ~10 MW / ~100 MW walls, ~556 GPUs per 10T replica.
- **CI** on GitHub Actions runs ruff, pytest, the TypeScript type check, vitest and a production build.

## Run it

```bash
# Web app
cd web
npm install
npm run dev          # http://localhost:5173
npm test             # engine tests (incl. TS == Python check)

# Python engine
cd engine
uv sync --extra dev --extra optim
uv run orbitalsim presets
uv run orbitalsim evaluate ref_100kw
uv run orbitalsim walls ref_100kw          # where each limit binds when you grow it
uv run orbitalsim explore ref_100kw        # grid search + Pareto front (power vs. cost/kW)
uv run orbitalsim optimise                 # NSGA-II, ~2 min: writes data/pareto_frontier_10t_moe.json for the web app
uv run orbitalsim czml constellation_sync > fleet.czml   # open in CesiumJS
uv run pytest
```

Deploy: the `web/` folder is a static Vite app, deployed on Vercel at [orbital-ai-datacenter.vercel.app](https://orbital-ai-datacenter.vercel.app) (`vercel.json` included, root directory `web`, every push to `main` redeploys).

```
$ uv run orbitalsim walls ref_100kw
Growing Reference satellite, 100 kW until each limit binds:
      121 GPUs     0.22 MW  Solar wing stiffness
      237 GPUs     0.43 MW  Launcher mass (Falcon 9 (reusable))
      284 GPUs     0.51 MW  Deployed area vs. heritage
      474 GPUs     0.85 MW  Debris impacts (1–10 cm) over lifetime
      520 GPUs     0.94 MW  Fairing volume (Falcon 9 (reusable))
      799 GPUs     1.44 MW  Radiator wing stiffness
```

```
$ uv run orbitalsim optimise
[heritage] 360,000 evaluations, 228 designs kept
  Train in ≤ 30 days        Assembled stations + DiLoCo   15 × 6.4 MW    30.0 days    16.1 B USD  margin 0.76 (station_mass)
  Train in ≤ 60 days        Assembled stations + DiLoCo    6 × 7.4 MW    60.0 days     7.4 B USD  margin 0.88 (isl_bandwidth)
  Train in ≤ 100 days       Assembled stations + DiLoCo    5 × 5.3 MW   100.0 days     4.3 B USD  margin 0.65 (isl_bandwidth)
[beyond_heritage] 360,000 evaluations, 283 designs kept
  Train in ≤ 60 days        Single assembled station       1 × 40.7 MW    60.0 days     7.5 B USD  margin 5.45 (station_mass)
```

### What the optimiser says

![Pareto front of the constellation optimiser](docs/img/optimiser.png)

- **Small-satellite constellations never make the front** for training: the 10T model does not fit in one satellite, and synchronous training across satellites needs ~100× the laser bandwidth available.
- **Within heritage** (no station heavier than the ISS, no array bigger than the ISS's), the winners are always a few assembled stations close to the ISS-mass limit (5–8 MW each), as many as the deadline needs. This is the hybrid architecture of the research, found from scratch.
- **Beyond heritage**, one single station wins up to ~40 MW: one replica means no DiLoCo loss. Above that, radiation restarts make several stations cheaper (5 × 18 MW for a one-month run).
- **Radiation pulls everything down to 400–450 km.** Trapped protons crash a GPU or its host every few days; each crash rolls the whole synchronous group back to its last checkpoint. At 800 km a 6 MW station loses half its time this way, at 420 km under 10 %. The optimiser also adds 1.5–10 kg of aluminium per GPU (13–70 mm) and runs the radiators at 363 K, the hottest the GPU junction allows.
- Cost per MW barely moves across the front (~$0.7 B per MW over 20 years, ~2.5× a ground datacenter; radiation adds ~6–15 %): **architecture decides feasibility and training time, not unit cost**.
- The result hinges on one assumption: that an uncorrectable HBM error crashes the job. If HBM errors could be absorbed in place, stations go back to 500 km with thin shields, and one station wins up to ~80 MW beyond heritage.

### Radiation

![Dose and restarts vs. altitude](docs/img/radiation.png)

| Orbit (dawn-dusk SSO, 10 mm Al) | 400 km | 500 km | 650 km | 800 km | 1,000 km | 1,400 km |
| --- | --- | --- | --- | --- | --- | --- |
| Dose, rad(Si)/year | 26 | 64 | 180 | 410 | 940 | 3,800 |
| Largest useful synchronous station (2.5 kg/GPU) | ~100 MW | ~47 MW | ~22 MW (600 km) | ~12 MW (700 km) | — | — |

Trapped protons (AP8) and electrons (AE8) are averaged over the orbit and turned into dose behind aluminium (SHIELDOSE-like). The check against Google's Suncatcher paper: 180 vs. 150 rad/year at 650 km. More than 90 % of the dose below 1,000 km comes from the South Atlantic Anomaly; above, the orbit enters the inner Van Allen belt. Dose limits a commercial GPU's life (HBM misbehaves from ~2 krad), and single-event effects measured by Google on a TPU (one silent corruption per ~17 rad, one uncorrectable HBM error per ~44 rad) set how often training restarts. Details in [docs/MODEL.md](docs/MODEL.md#11-radiation).

## Limits of the model

This is a first-order engineering model, not a mission design tool. Circular orbits, single-law wing stiffness, order-of-magnitude costs, a coarse debris table, static AP8/AE8 radiation belts without cosmic rays or solar flares, and radiation error rates measured on a Google TPU applied to NVIDIA GPUs. Every estimate is flagged in the catalogue and in the UI. See [docs/MODEL.md](docs/MODEL.md#known-simplifications).

## Roadmap

- SGP4 / skyfield propagation with J2 drift and real ground-station visibility.
- CesiumJS view fed by the CZML export.
- Editable component blocks in the 3D view.

## Sources

Main references (full list with links in [`data/catalog.json`](data/catalog.json)): Turyshev, *arXiv 2604.27197*; Google Project Suncatcher, *arXiv 2511.19468*; NVIDIA Vera Rubin NVL72 space platform; Supermicro GB200 NVL72 datasheet; NASA advanced solar array wing; Tesat SCOT80; Busek BHT-6000; EnerSys ABSL; BCG (Aug. 2026) and Bain (Jul. 2026) on orbital datacenter economics; ESA Space Environment Report 2026; DiLoCo, *arXiv 2311.08105*; Scaling laws for DiLoCo, *arXiv 2503.09799*; NASA AP8/AE8 trapped-particle models via IRBEM; NIST PSTAR/ESTAR; Meta, *The Llama 3 herd of models*, arXiv 2407.21783; Young (1974) on optimal checkpointing.

Earth textures: three.js examples (MIT), from NASA Visible Earth (public domain).

## Licence

MIT.

---

## En français

Démo en ligne : [orbital-ai-datacenter.vercel.app](https://orbital-ai-datacenter.vercel.app).

**Jusqu'où peut grandir un data center d'IA en orbite avant qu'une limite physique ne l'arrête ?**

Ce simulateur permet de composer un satellite à partir de blocs (GPU, panneaux solaires, radiateurs, batterie, liens laser, propulsion, structure), d'en faire une station assemblée en orbite ou une constellation, et de voir aussitôt les budgets (puissance, chaleur, masse, volume rangé, surface déployée, FLOPS, débit, coût) et les limites physiques classées de la plus proche à la plus lointaine, en 3D et à l'échelle réelle, satellite seul ou constellation autour du globe.

Principaux résultats du modèle : ~40 kg/kW ; un satellite seul bute d'abord sur la rigidité des ailes solaires vers 200 kW, pas sur le lanceur ; une station assemblée sort de l'expérience ISS vers 9 MW et devient trop souple vers 100 MW ; une constellation de petits satellites ne peut pas entraîner un modèle de 10T paramètres faute de débit laser ; l'architecture hybride (quelques nœuds de 4 à 8 MW + DiLoCo) entraîne un MoE de 10T en deux à trois mois. Les radiations (ceintures de Van Allen, anomalie de l'Atlantique Sud) sont modélisées : dose cumulée selon l'altitude, l'inclinaison et le blindage, erreurs et plantages des GPU, usure des panneaux, temps perdu en redémarrages.

L'onglet « Optimiser » montre le front de Pareto calculé par un algorithme génétique multi-objectif (NSGA-II, pymoo) sur 19 variables de conception : coût, temps d'entraînement et marge aux limites physiques. Sans dépasser l'héritage ISS, la meilleure solution est toujours quelques stations assemblées de 5 à 8 MW synchronisées par DiLoCo (par exemple 6 × 7,4 MW : 60 jours et ~7,4 milliards de dollars), vers 400-450 km d'altitude : plus haut, les protons piégés font planter les GPU trop souvent. Si l'on accepte d'aller au-delà de l'ISS, une seule grande station l'emporte jusqu'à ~40 MW. Chaque point du front s'ouvre dans le simulateur 3D.

Toutes les valeurs viennent de `data/catalog.json`, avec leurs sources et un drapeau « approx. » pour les estimations. Les équations sont dans `docs/MODEL.md`.
