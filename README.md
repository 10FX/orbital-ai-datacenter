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
| Recommended architecture | 4–8 assembled nodes of 4–8 MW, each with a full replica, synced with DiLoCo: ~2 months for a 10T MoE | Preset "Hybrid" |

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
- **Shareable designs**: the whole scenario lives in the URL.

## How it is built

```
data/            catalog.json (every component figure + sources + approx flags), presets.json, reference_results.json
web/             Vite + React + TypeScript + three.js / React Three Fiber app
  src/engine/    TypeScript physics engine (orbit, satellite, scenario, growth walls)
engine/          Python twin of the engine: CLI, CZML export for CesiumJS, design-space exploration (Pareto front)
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
uv sync --extra dev
uv run orbitalsim presets
uv run orbitalsim evaluate ref_100kw
uv run orbitalsim walls ref_100kw          # where each limit binds when you grow it
uv run orbitalsim explore ref_100kw        # grid search + Pareto front (power vs. cost/kW)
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

## Limits of the model

This is a first-order engineering model, not a mission design tool. Circular orbits, single-law wing stiffness, order-of-magnitude costs, a coarse debris table and no radiation-induced error model yet. Every estimate is flagged in the catalogue and in the UI. See [docs/MODEL.md](docs/MODEL.md#known-simplifications).

## Roadmap

- Multi-objective optimisation with pymoo (NSGA-II) over the full design space.
- SGP4 / skyfield propagation with J2 drift and real ground-station visibility.
- Radiation model (SEU / silent data corruption vs. shielding and altitude).
- CesiumJS view fed by the CZML export.
- Editable component blocks in the 3D view.

## Sources

Main references (full list with links in [`data/catalog.json`](data/catalog.json)): Turyshev, *arXiv 2604.27197*; Google Project Suncatcher, *arXiv 2511.19468*; NVIDIA Vera Rubin NVL72 space platform; Supermicro GB200 NVL72 datasheet; NASA advanced solar array wing; Tesat SCOT80; Busek BHT-6000; EnerSys ABSL; BCG (Aug. 2026) and Bain (Jul. 2026) on orbital datacenter economics; ESA Space Environment Report 2026; DiLoCo, *arXiv 2311.08105*.

Earth textures: three.js examples (MIT), from NASA Visible Earth (public domain).

## Licence

MIT.

---

## En français

Démo en ligne : [orbital-ai-datacenter.vercel.app](https://orbital-ai-datacenter.vercel.app).

**Jusqu'où peut grandir un data center d'IA en orbite avant qu'une limite physique ne l'arrête ?**

Ce simulateur permet de composer un satellite à partir de blocs (GPU, panneaux solaires, radiateurs, batterie, liens laser, propulsion, structure), d'en faire une station assemblée en orbite ou une constellation, et de voir aussitôt les budgets (puissance, chaleur, masse, volume rangé, surface déployée, FLOPS, débit, coût) et les limites physiques classées de la plus proche à la plus lointaine, en 3D et à l'échelle réelle, satellite seul ou constellation autour du globe.

Principaux résultats du modèle : ~40 kg/kW ; un satellite seul bute d'abord sur la rigidité des ailes solaires vers 200 kW, pas sur le lanceur ; une station assemblée sort de l'expérience ISS vers 9 MW et devient trop souple vers 100 MW ; une constellation de petits satellites ne peut pas entraîner un modèle de 10T paramètres faute de débit laser ; l'architecture hybride (quelques nœuds de 4 à 8 MW + DiLoCo) entraîne un MoE de 10T en environ deux mois.

Toutes les valeurs viennent de `data/catalog.json`, avec leurs sources et un drapeau « approx. » pour les estimations. Les équations sont dans `docs/MODEL.md`.
