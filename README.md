<div align="center">

# Orbital AI Datacenter

**How big can an AI datacenter in orbit get before physics says no?**

An open-source simulator that models every part of an AI satellite, rebuilds the projects announced so far, lets you design your own satellites and stations, fly them together in orbit, and searches every combination of today's technology for the best way to train a frontier model in space.

[**Live demo →**](https://orbital-ai-datacenter.vercel.app) &nbsp;·&nbsp; [Components](https://orbital-ai-datacenter.vercel.app/components) · [Satellites](https://orbital-ai-datacenter.vercel.app/station) · [Orbit](https://orbital-ai-datacenter.vercel.app/orbit) · [Optimiser](https://orbital-ai-datacenter.vercel.app/optimiser) · [Validation](https://orbital-ai-datacenter.vercel.app/validation) &nbsp;·&nbsp; [Guide](docs/GUIDE.md) · [Model and equations](docs/MODEL.md) &nbsp;·&nbsp; [Français](#en-français)

[![CI](https://github.com/10FX/orbital-ai-datacenter/actions/workflows/ci.yml/badge.svg)](https://github.com/10FX/orbital-ai-datacenter/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-React%20%C2%B7%20three.js-3178c6)
![Python](https://img.shields.io/badge/Python-pymoo%20NSGA--II-3776ab)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

[![Demo: landing page, 3D satellite, 100 MW station, constellation on the globe, optimiser](docs/img/demo.gif)](docs/media/demo.mp4)

<sub>45-second tour. Click for the full-resolution video (MP4).</sub>

</div>

## In 30 seconds

- **The question.** Frontier AI needs gigawatts. In a dawn-dusk orbit the sun almost never sets and space takes the heat away. So how far can you push an AI datacenter in orbit, and what breaks first?
- **The answer.** A single satellite tops out near **~<!--f:sat_wall_kw-->360<!--/f--> kW**: past that, even eight wings sway slower than the ISS wings (0.06 Hz), then a Falcon 9 cannot lift it. "Never done bigger" (more wing than the ISS, more mass than the ISS) is shown as a marker, never as a wall. A satellite assembled in orbit loses too much time to radiation crashes above ~<!--f:rad_high_mw-->18<!--/f--> MW at <!--f:high_km-->700<!--/f--> km, and becomes too flexible near **~<!--f:ceiling_mw-->72<!--/f--> MW**. Small-satellite swarms **cannot** train a frontier model: the lasers between them are ~<!--f:laser_gap-->90<!--/f-->× too slow. With parts that have flown and no cap from "never done", the best designs are **a few large assembled satellites of 20–60 MW**: a GPT-6-class model (8T-parameter MoE) in ~<!--f:d60_days-->60<!--/f--> days for ~$<!--f:d60_cost_b-->25<!--/f--> B (<!--f:d60_nodes-->5<!--/f--> × <!--f:d60_node_mw-->21.1<!--/f--> MW with DiLoCo), or ~<!--f:d180_days-->180<!--/f--> days for ~$<!--f:d180_cost_b-->7<!--/f--> B (<!--f:d180_nodes-->1<!--/f--> × <!--f:d180_node_mw-->32.3<!--/f--> MW). Held to the ISS's size, the same run takes 25 satellites of 4.7 MW for ~$27 B.
- **The work.** Every satellite part with sourced figures and its flight readiness, 14 AI models, 11 announced projects rebuilt from those parts, one physics engine in TypeScript (the reference, running live in the browser) with a Python twin for studies that agrees to 6 decimals, a validation bench against spacecraft that fly, two optimisers (a grid and NSGA-II, both in the browser), and a 3D app where every part is drawn at its real size and follows each edit live.
- **The sandbox.** Change any part or any global assumption (launch price, solar W/kg, radiation, laser rate…), compare two designs, read the sensitivity of each wall, undo, export to JSON or CSV, send the design to orbit and run its life on the globe. Tour of every page and tool: [docs/GUIDE.md](docs/GUIDE.md).

## The site

| Page | What you do there |
| --- | --- |
| [**Components**](https://orbital-ai-datacenter.vercel.app/components) | Every part, its numbers, sources and readiness (TRL, what proves it). Add your own part. |
| [**Satellites**](https://orbital-ai-datacenter.vercel.app/station) | Rebuilt projects and your own designs. Pick each part or leave it on Auto; past one Starship the same builder assembles the design in orbit from modules. Every limit opens its full calculation. |
| [**Orbit**](https://orbital-ai-datacenter.vercel.app/orbit) | Send designs and constellations to orbit, check laser range between groups, and run their life on the globe up to 1 year per second. |
| [**Optimiser**](https://orbital-ai-datacenter.vercel.app/optimiser) | Best design per case for one fleet power, your design among them, and NSGA-II running live. |
| [**Validation**](https://orbital-ai-datacenter.vercel.app/validation) | The engine against the ISS, iROSA, Starcloud-1 and Suncatcher M1, gaps shown as they are. |

## What the model finds

| Question | Answer | Try it |
| --- | --- | --- |
| Mass per kW of compute | ~<!--f:kg_per_kw-->42<!--/f--> kg/kW launched, ~167 L/kW stowed, ~8.7 m²/kW deployed (solar wings calibrated on the ISS iROSA) | [Reference satellite](https://orbital-ai-datacenter.vercel.app/station?preset=ref_100kw) |
| What stops one satellite? | **Wing stiffness**: past ~<!--f:sat_wall_kw-->360<!--/f--> kW even eight wings (as many as the ISS) sway slower than 0.06 Hz, the softest large wings ever flown; then a Falcon 9 cannot lift it. Flying more wing than the ISS is only flagged as beyond heritage | Growth tab |
| Biggest satellite on one Starship | ~2.3 MW fits in 100 t, but needs ~17,600 m² of solar wings (~7× the ISS) | [Biggest single satellite](https://orbital-ai-datacenter.vercel.app/station?preset=biggest_starship) |
| Biggest assembled station | ~<!--f:iss_mw-->9<!--/f--> MW (ISS-class mass), ~<!--f:rad_high_mw-->18<!--/f--> MW (radiation restarts at <!--f:high_km-->700<!--/f--> km, ~<!--f:rad_low_mw-->140<!--/f--> MW at 420 km), **~<!--f:span_mw-->72<!--/f--> MW** (rigidity, ~800 m span). Debris only bites past ~<!--f:debris_mw-->530<!--/f--> MW: a module is lost when a hit brings over 40 J/g | [100 MW station](https://orbital-ai-datacenter.vercel.app/station?preset=station_100mw) |
| Train a GPT-6-class model across 200 small satellites | Impossible: one copy needs ~<!--f:min_gpus-->334<!--/f--> Rubin GPUs, so satellites must split it and need ~<!--f:need_tbps-->28<!--/f--> Tbit/s each; lasers give ~<!--f:have_tbps-->0.3<!--/f--> | [Constellation](https://orbital-ai-datacenter.vercel.app/orbit?preset=constellation_sync) |
| Can the announced projects do it? | Not at 30 MW with today's parts: their satellites are too small to hold a frontier model, so the lasers or the wings block them | [Optimiser](https://orbital-ai-datacenter.vercel.app/optimiser) |
| Where to fly? | **~500 km.** Trapped protons crash GPUs every few days; at 800 km a 6 MW station loses half its time to restarts, at 420 km under 10 % | Radiation, below |
| Specialised modules or identical cells? | About the same mass at equal compute (~200–220 t for 3.4 MW), **if** each compute module berths across from a radiator segment, next to a power segment. Grouped by kind, cables weigh ~3× and cooling lines ~11× more and the truss goes soft (first mode 7 mHz, under the 10 mHz floor). With wings held at 0.06 Hz, cells and modules need about the same truss (~450–465 m) |  [Assemble](https://orbital-ai-datacenter.vercel.app/station?mode=assembly) |
| How long does it last? | The 100 kW reference flies its 5 years: compute holds at ~92 % (eclipse included) until the arrays fall short at 5.1 years. Without thrust it would re-enter in ~15 months; Starcloud-1, which has none, in ~6 | [Orbit](https://orbital-ai-datacenter.vercel.app/orbit?preset=ref_100kw&send=1) |
| Best architecture | **A few assembled satellites of 20–60 MW** (DiLoCo when there are several). GPT-6 class in <!--f:d60_days-->60<!--/f--> days for ~$<!--f:d60_cost_b-->25<!--/f--> B (<!--f:d60_nodes-->5<!--/f--> × <!--f:d60_node_mw-->21.1<!--/f--> MW, the lasers binding), in <!--f:d180_days-->180<!--/f--> days for ~$<!--f:d180_cost_b-->7<!--/f--> B (<!--f:d180_nodes-->1<!--/f--> × <!--f:d180_node_mw-->32.3<!--/f--> MW, its wings at the 0.06 Hz floor). Held to ISS size: 5–25 satellites of 4.7–6.9 MW | [Optimiser](https://orbital-ai-datacenter.vercel.app/optimiser) |

| Every part, sourced | Known projects and your designs |
| --- | --- |
| ![Components](docs/img/components.png) | ![Station gallery](docs/img/gallery.png) |
| **A 150 kW satellite at real scale** | **A 100 MW station of 1,000 docked cells** |
| ![Satellite](docs/img/satellite.png) | ![Station](docs/img/station.png) |
| **200 satellites in orbit: laser links in red are the bottleneck** | **Best design per case** |
| ![Constellation](docs/img/globe.png) | ![Optimiser](docs/img/optimiser.png) |

**Past one Starship V3, the same builder assembles the design in orbit: 1,600 GPUs (4.5 MW) become 8 compute modules on 2 parallel trusses, every part at real size**

![Assembled station](docs/img/assembly.png)

## Architecture

```mermaid
flowchart LR
  subgraph data["data/ · single source of truth"]
    C["catalog.json<br/>components, physics, costs<br/>+ sources + approx flags"]
    P["presets.json<br/>7 scenarios"]
    K["projects.json<br/>11 known projects"]
  end
  subgraph py["engine/ · Python"]
    E1["orbitalsim<br/>orbit · satellite · scenario"]
    O["NSGA-II optimiser<br/>pymoo, 19 variables"]
    CLI["CLI: evaluate · walls ·<br/>explore · optimise · czml"]
  end
  subgraph web["web/ · React + TypeScript"]
    E2["TS engine<br/>same equations"]
    G["grid optimiser<br/>+ multi-group orbits"]
    UI["Landing + 4 tabs<br/>three.js / R3F"]
  end
  C --> E1 & E2
  P --> E1 & E2
  E1 --> O --> F["pareto_frontier.json"] --> UI
  E1 --> R["reference_results.json"] -. "vitest: TS == Python to 1e-6" .-> E2
  K --> E1 & E2
  E2 --> G --> UI
  E2 --> UI
```

- **TypeScript is the reference engine.** It runs every page live, the grid optimiser and the in-browser NSGA-II. The Python package (`engine/`) is its twin for studies: the published Pareto front, CLI and CZML export. Both implement [the same equations](docs/MODEL.md), and a test fails if they drift apart on any preset.
- **One source of truth.** Every figure lives in [`data/catalog.json`](data/catalog.json) with a dated source and an `approx` flag when it is an estimate; the headline figures of this README are generated from the engine (`npm run figures`) and checked in CI.
- More on the engines, radiation, the bill of materials and the optimisers: [docs/GUIDE.md](docs/GUIDE.md#engines-and-data).

## Stack

| | |
| --- | --- |
| Web | React 19, TypeScript, Vite, three.js / React Three Fiber, postprocessing, Motion |
| Engine | Python 3, NumPy, pymoo (NSGA-II), uv, ruff, pytest |
| Quality | vitest, cross-engine reference test, GitHub Actions |
| Delivery | Vercel (every push to `main` redeploys), Playwright + ffmpeg for the demo media |

## Run it

```bash
# Web app
cd web
npm install
npm run dev          # http://localhost:5173 (landing), /components, /station, /orbit, /optimiser
npm test             # engine tests, including TS == Python
npx vite build && npx vite preview & node e2e/smoke.mjs   # every page loads without errors (needs Playwright)

# Python engine
cd engine
uv sync --extra dev --extra optim
uv run orbitalsim presets
uv run orbitalsim evaluate ref_100kw
uv run orbitalsim walls ref_100kw          # where each limit binds as you grow it
uv run orbitalsim optimise                 # NSGA-II, ~2 min, writes data/pareto_frontier.json
uv run orbitalsim czml constellation_sync > fleet.czml   # open in CesiumJS
uv run pytest

# Screenshots and demo video (Playwright + ffmpeg)
cd showcase
npm install && npx playwright install chromium
npm run all
```

<details>
<summary>Example CLI output</summary>

```
$ uv run orbitalsim walls ref_100kw
Growing Reference satellite, 100 kW until each limit binds:
       49 GPUs     0.14 MW  Solar wing stiffness
      123 GPUs     0.34 MW  Deployed area vs. heritage
      158 GPUs     0.44 MW  Launcher mass (Falcon 9 (reusable))
      320 GPUs     0.90 MW  Fairing volume (Falcon 9 (reusable))
      522 GPUs     1.46 MW  Radiator wing stiffness
    1,658 GPUs     4.64 MW  Debris impacts (≥1 cm) over lifetime
```

```
$ uv run orbitalsim walls station_100mw
Growing Assembled station, 100 MW until each limit binds:
       93 cells    9.11 MW  Assembly experience (ISS mass)
      179 cells   17.54 MW  Radiation restarts (marginal compute)
      738 cells   72.32 MW  Station span (rigidity, attitude)
    5,392 cells  528.42 MW  Modules lost to debris per year
```

</details>

<details>
<summary>What the optimiser says, in detail</summary>

- **Small-satellite constellations never make the front** for training: the GPT-6-class model does not fit in one satellite, and synchronous training across satellites needs ~100× the laser bandwidth available.
- **Beyond heritage** (the default since 16 Dec. 2026: "never done bigger" is a marker, not a wall), a few big assembled satellites win: <!--f:d60_nodes-->5<!--/f--> × <!--f:d60_node_mw-->21.1<!--/f--> MW with DiLoCo for <!--f:d60_days-->60<!--/f--> days (~$<!--f:d60_cost_b-->25<!--/f--> B, lasers binding), a single 60 MW one for 100 days (~$14 B) and a single <!--f:d180_node_mw-->32.3<!--/f--> MW one for <!--f:d180_days-->180<!--/f--> days (~$<!--f:d180_cost_b-->7<!--/f--> B). The biggest single satellite on the front is ~65 MW (~90 days): past that, its power wings can no longer hold 0.06 Hz.
- **Within heritage** (no satellite heavier than the ISS, no array bigger than the ISS's; the strict mode of the optimiser), the winners are always assembled satellites of 4–7 MW, as many as the deadline needs: 25 × 4.7 MW for 60 days (~$27 B, close to the ISS array area), 10 × 6.7 MW for 100 days (~$15 B), 5 × 6.9 MW for 180 days (~$8 B, where each node's ~1.1 Tbit/s of 4-bit outer gradients binds). Every pick sits exactly on the GPU wear limit (75 % of the GPUs alive after 5 years): the optimiser trades radiator temperature against a few percent of spare GPUs.
- **Radiation pulls everything down to ~460–520 km.** Each crash rolls the whole synchronous group back to its last checkpoint. The optimiser also adds aluminium around the GPUs and runs the radiators at ~356 K (junction ~98 °C) with 1–3 % spare GPUs. It used to run them at 363 K, the hottest the junction allows, until the engine counted GPU deaths: at 105 °C they die ~2× faster and only ~64 % are left after 5 years.
- **Only flown parts in the search.** The optimiser reads each part's readiness from the catalogue and only uses TRL 7+ radiators, lasers and launchers. One-sided radiators bolted on the bus are capped by the bus walls (~4 × V^(2/3)), so at station scale it picks the ISS deployable panels (14 kg/m², flown); the lighter honeycomb panels (TRL 5) are left out.
- Cost per MW barely moves across the front (~$0.9 B per MW over 20 years, ~3× a ground datacenter; radiation adds ~6–15 %, dead GPUs ~10 %): **architecture decides feasibility and training time, not unit cost**.
- The result hinges on one assumption: that an uncorrectable HBM error crashes the job. If HBM errors could be absorbed in place, stations go back to ~500 km with thin shields and single stations grow much larger beyond heritage (not re-run since the December 2026 calibration).

</details>

<details>
<summary>Radiation vs. altitude</summary>

![Dose and restarts vs. altitude](docs/img/radiation.png)

| Orbit (dawn-dusk SSO, 10 mm Al) | 400 km | 500 km | 650 km | 800 km | 1,000 km | 1,400 km |
| --- | --- | --- | --- | --- | --- | --- |
| Dose, rad(Si)/year | 26 | 64 | 180 | 410 | 940 | 3,800 |
| Largest useful synchronous station (2.5 kg/GPU) | ~100 MW | ~47 MW | ~22 MW (600 km) | ~12 MW (700 km) | — | — |

More than 90 % of the dose below 1,000 km comes from the South Atlantic Anomaly; above, the orbit enters the inner Van Allen belt. Dose limits a commercial GPU's life (HBM misbehaves from ~2 krad), and single-event effects (one silent corruption per ~17 rad, one uncorrectable HBM error per ~44 rad, measured on a TPU) set how often training restarts. Details in [docs/MODEL.md](docs/MODEL.md#11-radiation).

</details>

## Limits of the model

A first-order engineering model, not a mission design tool: circular orbits, single-law wing stiffness, order-of-magnitude costs, a coarse debris table, static AP8/AE8 belts without cosmic rays or solar flares, and radiation error rates measured on a Google TPU applied to NVIDIA GPUs. Every estimate is flagged in the catalogue and in the UI. See [known simplifications](docs/MODEL.md#known-simplifications).

**Next:** SGP4 propagation with J2 drift and ground-station visibility, CesiumJS view from the CZML export.

## Sources

Turyshev, *arXiv 2604.27197* · Google Project Suncatcher, *arXiv 2511.19468* · NVIDIA Vera Rubin NVL72 space platform · Supermicro GB200 NVL72 datasheet · NASA advanced solar array wing · Tesat SCOT80 · Busek BHT-6000 · EnerSys ABSL · BCG (Aug. 2026) and Bain (Jul. 2026) on orbital datacenter economics · ESA Space Environment Report 2026 · DiLoCo, *arXiv 2311.08105* · Scaling laws for DiLoCo, *arXiv 2503.09799* · NASA AP8/AE8 via IRBEM · NIST PSTAR/ESTAR · Meta, *The Llama 3 herd of models*, arXiv 2407.21783 · Young (1974) on optimal checkpointing. Full list with links in [`data/catalog.json`](data/catalog.json).

Earth textures: NASA Blue Marble Next Generation (day), Black Marble 2016 (city lights) and GEBCO relief, at 2048 px (landing), 4096 px (High) and 8192 px (Ultra), built by [`web/scripts/make_earth_textures.py`](web/scripts/make_earth_textures.py); the Low and Mid levels use the three.js example textures (MIT), from NASA Visible Earth (public domain).

## Licence

MIT.

---

## En français

**Jusqu'où peut grandir un data center d'IA en orbite avant qu'une limite physique ne l'arrête ?** [Démo en ligne](https://orbital-ai-datacenter.vercel.app).

Le site tient en cinq pages. **Composants** : chaque pièce, ses chiffres, ses sources et sa maturité (TRL), et vos pièces sur mesure. **Satellites** : les projets annoncés reconstruits et vos designs ; au-delà d'un Starship, le même constructeur assemble le design en orbite. **Orbite** : on y envoie designs et constellations et on fait tourner leur vie sur le globe. **Optimiseur** : le meilleur design par cas, le vôtre parmi eux, et NSGA-II en direct. **Validation** : le moteur face à de vrais engins. C'est un bac à sable : hypothèses globales en curseurs, comparaison A/B, sensibilité de chaque mur, annuler, export JSON/CSV. Visite complète : [docs/GUIDE.md](docs/GUIDE.md).

**Résultats.** Environ <!--f:kg_per_kw-->42<!--/f--> kg par kW de calcul. Un satellite seul bute vers <!--f:sat_wall_kw-->360<!--/f--> kW sur la rigidité des ailes : même avec huit ailes (comme l'ISS), elles oscillent plus lentement que 0,06 Hz, les plus souples jamais pilotées ; puis un Falcon 9 ne peut plus le lancer. « Jamais fait plus gros » (plus d'ailes ou plus de masse que l'ISS) est affiché comme repère, jamais comme mur. Un satellite assemblé devient trop souple vers <!--f:ceiling_mw-->72<!--/f--> MW. Les radiations (ceintures de Van Allen, anomalie de l'Atlantique Sud) font planter les GPU : au-dessus de ~500 km, une grande station perd trop de temps en redémarrages. Une constellation de petits satellites ne peut pas entraîner un modèle classe GPT-6 (8T paramètres, MoE) : une copie demande ~334 GPU Rubin, et les liens laser sont environ <!--f:laser_gap-->90<!--/f--> fois trop lents pour la répartir. Avec des pièces qui ont volé (TRL 7+) et sans plafond « jamais fait », les meilleurs designs sont **quelques grands satellites assemblés de 20 à 60 MW** : environ <!--f:d60_days-->60<!--/f--> jours pour ~<!--f:d60_cost_b-->25<!--/f--> milliards de dollars (<!--f:d60_nodes-->5<!--/f--> × <!--f:d60_node_mw-->21.1<!--/f--> MW avec DiLoCo, les lasers limitent), ou <!--f:d180_days-->180<!--/f--> jours pour ~<!--f:d180_cost_b-->7<!--/f--> milliards (<!--f:d180_nodes-->1<!--/f--> × <!--f:d180_node_mw-->32.3<!--/f--> MW, ses ailes au plancher de 0,06 Hz). En restant à la taille de l'ISS, il faudrait 25 satellites de 4,7 MW pour ~27 milliards. La page Validation compare le moteur à de vrais engins (ISS, iROSA, Starcloud-1, Suncatcher), dans l'onglet Satellites, tout est un satellite : un design trop gros pour un seul Starship V3 (masse, volume, ou ailes trop souples même à 8) devient automatiquement un satellite assemblé en orbite en plusieurs lancements, sur une ou plusieurs poutres parallèles, avec les mêmes réglages ; il est monté à partir de modules différents (calcul, énergie, radiateurs, cœur) reliés par de vrais câbles et tuyaux, avec centre de masse, rigidité et efforts d'amarrage, le tout en 3D à taille réelle (baies NVL72, panneaux, réservoirs, propulseurs, terminaux laser, poutre en treillis) qui suit chaque modification sans bouger la caméra, et la page Orbite fait voler un design minute par minute (éclipse, batterie, température) puis sur toute sa vie (usure, dose, ergol, débris, rentrée).

**Méthode.** Toutes les valeurs viennent de `data/catalog.json`, avec leurs sources et un drapeau « approx. » pour les estimations. Les équations sont dans `docs/MODEL.md`. Le moteur de référence est en TypeScript (navigateur, optimiseurs) ; son jumeau Python sert aux études (front de Pareto publié), et un test vérifie qu'ils donnent les mêmes résultats à 6 décimales.

**Construit avec l'IA.** La question, le périmètre et les décisions sont les miens ; Claude (Anthropic) a servi d'assistant de recherche et de binôme de programmation, de la revue de littérature au déploiement, en passant par les tests et la vidéo de démo générée par script.
