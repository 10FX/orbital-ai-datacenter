# Physical model

First-order model, built to answer one question: **when an AI datacenter in orbit grows, which physical limit binds first?** Every number comes from [`data/catalog.json`](../data/catalog.json), with its source and an `approx` flag when it is an estimate. The same model is implemented twice, in TypeScript ([`web/src/engine`](../web/src/engine)) for the interactive app and in Python ([`engine/src/orbitalsim`](../engine/src/orbitalsim)) for batch studies. A test compares both on every preset to 6 decimals.

## 1. Orbit

Circular orbit at altitude *h*, radius *r = R⊕ + h*.

- Period *T = 2π √(r³/μ)*, velocity *v = √(μ/r)*.
- Sun-synchronous inclination from the J2 nodal drift: *cos i = −Ω̇☉ / (1.5 n J2 (R_eq/a)²)*, with *Ω̇☉ = 360°/year*. Gives 97.8° at 600 km.
- Eclipse fraction for a beta angle β (cylindrical shadow): *f = acos(√(h² + 2R⊕h) / (r cos β)) / π* when *β < asin(R⊕/r)*, else 0. A dawn-dusk orbit keeps β around 60–90°, so eclipses are short and seasonal; any other orbit sees β = 0 at worst (~36 min per orbit at 550 km).

## 2. Power

- Compute *P_c = N_gpu × (P_gpu + P_host)*: the chip (2.3 kW for Rubin) plus its share of the host part (Vera CPUs, NVLink switches, NICs: 0.5 kW per GPU), i.e. ~200 kW per NVL72 rack as NVIDIA quotes (190–230 kW).
- Housekeeping is the sum of the parts: avionics, ground link, attitude-control units, and the thermal-loop pumps (12 W per kW of heat).
- Load *P_load = P_c + P_isl + P_housekeeping*.
- Battery keeps a fraction of the load through the worst eclipse plus a 30 min safe-mode reserve, sized at 30 % depth of discharge (≈30,000 LEO cycles) and for its end-of-life capacity (one cycle per eclipse, `fade_per_1000_cycles`).
- Array, end of life: *P_EOL = (P_load + E_eclipse / (t_sun × η_batt)) / η_PMAD*.
- Array, start of life: *P_BOL = P_EOL / (1 − d)^years*. With silicon cells this gives ≈<!--f:arr_per_kw-->1.3<!--/f--> kW of array per kW of compute (reference satellite).
- Area *A = P_BOL / (1361 W/m² × η_cell × packing)*, mass from the wing-level W/kg, stowed volume from kW/m³.

### Bill of materials (v2)

A design is a list of parts from [`data/catalog.json`](../data/catalog.json): accelerator and count, host, solar cells and wings, radiator type and temperature, battery, PMAD, laser terminals, ground link, attitude-control units, avionics, thrusters, launcher. Four quantities can be **sized automatically** (left empty) or **set by hand**:

| Part | Automatic | Set by hand: what the engine checks |
| --- | --- | --- |
| Solar array (kW at start of life) | load + recharge at end of life | `power_supply`: the GPUs are throttled by *P_EOL,installed / P_EOL,needed* |
| Radiator area (m²) | *Q / q(T)* at the chosen temperature | the radiator runs hotter, *T = ((Q / (A × faces) + q_abs) / εσ)^¼*, and `junction_temp` catches it |
| Battery (kWh) | eclipse + reserve at the depth of discharge | `battery_energy` |
| Attitude-control units | lightest set storing the momentum below | `adcs_momentum` (one unit kept spare) |

Attitude control: drag and light pressure (4.56 µN/m²) act 5 % of the span off the centre of mass, and the gravity gradient twists the wings at a 1° pointing error (*τ = 3μ/r³ × I × sin 2θ / 2*, with *I = m_wings × span² / 12*). The momentum *H = τ × T_orbit / 4 × 2* is stored until desaturation. Without a chosen part, the engine takes the lightest of small wheels, large wheels or ISS-class CMGs, at least 4 units. A 100 kW satellite needs a few hundred N·m·s (four large wheels); a 2 MW satellite ~8,000 N·m·s.

PMAD is its own part (~2 kg and ~2,000 USD per kW, 92 % efficient). Priced parts (avionics, ground link, attitude control, PMAD, thermal loop) are costed at their own price; the rest of the bus at 1,000 USD/kg.

## 3. Heat

All electrical power ends up as heat: *Q = P_load + PMAD losses*.

- Net flux per m² of panel: *q = faces × (ε σ T⁴ − q_abs)*, with *q_abs ≈ 250 W/m²* per face (Earth IR + albedo, approx.).
- At 350 K, two faces: ≈1,030 W/m², so ≈1 m² per kW (the SpaceX AI1 announcement quotes 110 m² for ~100 kW).
- GPU junction ≈ *T_radiator + 15 K* (loop + cold plate). This is why the radiator temperature cannot simply be raised: area falls as T⁴ but the chips cook above ~105 °C, and they die about twice as fast every 10 °C (section 15).
- **Sized for end of life.** UV and atomic oxygen darken the radiator coating (Ag/FEP solar absorptance 0.08 → 0.20, NASA GSFC). On the share of sunlight a panel sees (10 % edge-on in a dawn-dusk orbit, 25 % otherwise) that adds ~16 W/m² (dawn-dusk) to ~41 W/m² per face. Radiators are sized with the aged value (about +4 % area at 350 K); `thermal.junction_bol_k` gives the cooler day-one junction.

## 4. Structure and stiffness

Each wing is a rectangle of aspect ratio 3. Its first bending mode follows *f = f_ref (L_ref / L)ⁿ*, fitted on two wings measured in flight: the ROSA experiment on the ISS (0.40 Hz on orbit for a 4.67 m × 1.67 m blanket, *L_ref* = 4.83 m in the engine's length) and the ISS 2A wing (0.060 Hz in a 2009 on-orbit modal test; the law gives 0.063 Hz for its ~310 m², not fitted). The two give *n* ≈ 1: real wings grow their booms with their size, at about constant W/kg (a boom of diameter ∝ L has EI ∝ L³ for a mass per length ∝ L, so *f ∝ 1/L*). The attitude control needs *f ≥ 0.06 Hz*: the ISS wings, the softest large wings ever flown (NASA studies ask 0.05-0.1 Hz). A lower floor such as 0.01 Hz would need an attitude control 5-10× slower than anything flown. A growing satellite may carry up to 8 wings (the ISS flies eight): the scaling walls add wings up to that count (`limits.max_solar_wings`).

Until 16 Dec. 2026 the law was *n* = 2 from 0.1 Hz at 12.5 m (a design requirement, not a flight): it made an ISS-size wing ~5× too soft and put the wall of one satellite at ~140 kW. With the measured law and the 0.06 Hz floor, two wings hold to ~<!--f:sat_wall_2w_kw-->90<!--/f--> kW and eight to ~<!--f:sat_wall_kw-->360<!--/f--> kW (with *w* wings, *f ∝ wⁿ ᐟ ²*): that is the first physical wall of one satellite, then the Falcon 9's mass (~<!--f:f9_mass_kw-->440<!--/f--> kW). Flying more wing than the ISS's ~3,000 m² (~<!--f:heritage_kw-->340<!--/f--> kW) is **flagged, not blocking**: since 16 Dec. 2026 "never done bigger" limits (deployed area, ISS mass, span flown) are markers in the results and the walls list, and only physical limits stop a design. The optimiser's strict "heritage" mode still treats them as limits, to show what parts and sizes that have flown allow.

ADCS, frame, harness, hinges = 25 % of the mass of everything else (Turyshev).

## 5. Drag and propellant

*F = ½ ρ(h) v² C_D A_front*, with the density from NRLMSIS 2.1 averaged over the globe, local time and season at high solar activity (F10.7 = 200; 8.7×10⁻¹³ kg/m³ at 550 km, log-interpolated in a table from 200 to 2,000 km; it replaced a single exponential that was 2× too thin at 700 km and 9× at 1,000 km; solar minimum is 10-25× thinner below 600 km), and *A_front = 15 %* of the deployed area (panels flown edge-on). Δv over life plus a fixed budget (deorbit, avoidance), propellant from the rocket equation with a Hall thruster at 2,000 s. Mass and drag are iterated to convergence.

## 6. Launch

Satellites per launch = *min(⌊payload / mass⌋, ⌊usable volume / packed volume⌋)*, packed volume = raw stowed volume / 0.5 fill factor. At ~<!--f:kg_per_kw-->42<!--/f--> kg/kW and ~<!--f:l_per_kw-->173<!--/f--> L/kW (packed) the reference satellite's density is ~<!--f:sat_density-->240<!--/f--> kg/m³, above the ~120–230 kg/m³ "switch-over" density of Falcon 9 and Starship: launchers are **mass-limited**.

## 7. Stations (in-orbit assembly)

A station is *N* autonomous cells (each one the satellite above, with its own power and radiators: carrying MW over hundreds of metres of cable or fluid loop is too heavy) docked into a flat sheet, +12 % for ports, beams and fibre.

| Limit | Model | Where it binds (100 kW cells) |
| --- | --- | --- |
| Assembly experience | station mass vs. ISS (420 t) | ~<!--f:iss_mw-->9.0<!--/f--> MW |
| Untracked debris | cells destroyed per year (hit > 40 J per gram of the cell: ~13 cm for a 4 t cell; flux ≥1 cm × d^-1.5 × area), vs. ~1 replacement flight a year | ~<!--f:debris_mw-->530<!--/f--> MW |
| Truss bending mode | span √(area) vs. ~<!--f:max_span_m-->750<!--/f--> m (§26) | ~<!--f:span_mw-->63<!--/f--> MW |
| Cost and cadence (programme limits, not scaling walls) | launches vs. cadence over the deployment time; lifetime cost vs. budget | ~<!--f:cadence_mw-->160<!--/f--> MW by launch cadence (~<!--f:cadence_cost_20y_b-->150<!--/f--> B USD over 20 years) |

## 8. Fleet and workload

- The site models **training only**. Models to train are the latest generation (catalogue `models`, Dec. 2026): DeepSeek-V4-Pro (1.6T / 49B active, 33T tokens), Kimi K3 (2.8T), Qwen3.8-2.4T, GLM-5.3, Mistral Large 4, a closed-frontier class sized on Epoch AI's GPT-6 estimate (~9.3e26 FLOP) and a 10× projection (~1e28 FLOP). Undisclosed figures are flagged `approx`.
- Minimum GPUs to hold one replica: *params × bytes/param / HBM*, with 12 bytes/param for FP8 + Muon-class training and 16 for BF16 + Adam. The GPT-6 class (8T) needs ~<!--f:min_gpus-->334<!--/f--> Rubin GPUs, more than one satellite.
- Throughput per GPU follows the model's precision mix: *1 / ((1 − f) / FLOPS_FP8 + f / FLOPS_FP4,dense)*, with *f* the share of FLOPs in FP4 (routed experts in DeepSeek-V4 and Kimi K3).
- **Gradient exchange, from first principles** (Dec. 2026). One training step of a synchronous group takes *t = 6 × active params × B / (GPUs × FLOPS × MFU)*, with *B* = 16 M tokens per batch (Llama 3 405B). Per node, a ring all-reduce moves *2(N−1)/N × params × bits*.
  - *Data parallel across nodes:* 16-bit gradients every step, within 14 % of the step: *needed = 2(N−1)/N × P × 16 / (0.14 t)*. 0.14 reproduces the 198 Gbit/s that Decoupled DiLoCo (arXiv 2604.21428) reports for data parallel at 5B parameters, 5 s steps, 8 sites, 95 % utilisation.
  - *DiLoCo, a full replica per node:* 4-bit outer gradients (Streaming DiLoCo, arXiv 2501.18512: no loss from FP32 to FP4), the whole model within 10 inner steps: *needed = 2(M−1)/M × P × 4 / (10 t)*. 10 reproduces both Streaming DiLoCo (1.1 vs 390 Gbit/s) and Decoupled DiLoCo (0.84 vs 198 Gbit/s). The GPT-6 class (8T) on <!--f:hyb_node_mw-->5.9<!--/f--> MW nodes (`hybrid_diloco`): steps of ~<!--f:hyb_step_s-->3.7<!--/f--> s, ~<!--f:hyb_tbps-->1.4<!--/f--> Tbit/s per node. Range: ~<!--f:hyb_tbps_h100-->0.14<!--/f--> Tbit/s if the exchange could spread over a classic DiLoCo period (*H* = 100), ~<!--f:hyb_tbps_16bit-->5.8<!--/f--> Tbit/s with unquantised 16-bit outer gradients.
  - *Model split across nodes* (it does not fit in one): datacenter scale-out bandwidth, 533 Gbit/s per GPU (two thirds of an 800G NIC). This is the worst case (tensor or expert parallelism between satellites); the `pipeline` strategy splits by layers instead (section 31).
  - *SparseLoCo* (strategy `sparseloco`) and *model split in compressed pipeline stages* (strategy `pipeline`): section 31.
  - Latency is not a limit yet: light takes 0.3 ms per 100 km, against steps of seconds; a 200-node synchronous ring at ~1,000 km spacing would add ~1.3 s per step (shown in the limit sheet, not counted).
- Effective MFU = *MFU × strategy factor × min(1, provided / needed)*. For DiLoCo the strategy factor is *0.95 / (1 + 0.011 × log2(M)²)* with *M* replicas (one per node): ~0.87 at 8 replicas, ~0.68 at 64. Calibrated on Charles et al. 2025 (*Scaling laws for DiLoCo*), where the loss gap to data-parallel grows with *M* (+0.3 % at *M* = 4 for 10B parameters, +1.1 % at *M* = 8 for 2.4B) and shrinks with model size.
- Nodes flying in a formation cluster must stay at least 3 spans apart (limit `cluster_spacing`).
- Training time = *6 × active params × tokens / (GPUs × FLOPS × MFU_eff × availability)*. Hybrid <!--f:hyb_nodes-->6<!--/f--> × <!--f:hyb_node_mw-->5.9<!--/f--> MW + DiLoCo trains the GPT-6 class in ~<!--f:hyb_months-->7<!--/f--> months (~<!--f:hyb_gpu_days-->2.0 × 10⁶<!--/f--> useful GPU-days, after radiation restarts).

## 9. Growth walls

For a satellite the engine grows the GPU count; for a station, the number of cells. For each limit that tightens with size it finds by bisection the largest size that still respects it. The walls, sorted, are the core output: *what stops you first*.

## 10. Constellation optimiser

`orbitalsim optimise` (module `constellation.py`, needs the `optim` extra) searches whole architectures with pymoo's NSGA-II.

- **Variables (<!--c:n_vars-->23<!--/c-->)**: satellite or station, GPU model, GPUs per satellite/cell (8–2,000, log), cells per station (2–3,000, log), solar technology, number of wings (<!--c:wings_lo-->2<!--/c-->–<!--c:wings_hi-->8<!--/c-->), radiator type and temperature (300–365 K; the junction limit binds at 363 K), laser terminal and count, launcher, altitude (400–1,500 km), shielding (0–12 kg of aluminium per GPU, up to ~90 mm), dawn-dusk SSO or 53° inclined, number of nodes (1–1,000, log), Walker or formation cluster, planes, cluster spacing, training strategy (DiLoCo, synchronous, SparseLoCo or compressed pipeline, section 31), spare GPUs (0–60 %), robotic servicing or none, power electronics (PMAD) and thruster. The parts offered for each choice come from the readiness mode (section 18). Each lives in [0, 1] and is decoded to a full scenario; everything else comes from the base preset (workload, budget, deployment time, lifetime).
- **Objectives**: total cost (hardware + launch + 5 years of operations), training time, and margin = the worst ratio among the scaling walls. Compute is not a fourth objective: for a given architecture it is the inverse of the training time.
- **Constraints**: the shared verdict (section 21): every limit that blocks in the chosen verdict ≤ 1, and a training run that can happen, inside the fleet's training window (section 19). In *heritage* mode the flight-experience markers (ISS mass, ISS array area) and the debris markers block too; in *beyond heritage* (the site's default since 16 Dec. 2026) they neither block nor count in the margin: "never done bigger" is a marker, not physics. Satellites carry <!--c:wings_lo-->2<!--/c-->–<!--c:wings_hi-->8<!--/c--> wings (`solar_wing_count`, section 20); the scaling walls of one satellite use the most allowed.
- **Search**: population 200, 300 generations, 3 seeds, initial population seeded with one design per architecture family (small-satellite constellation, ~1 MW satellites, one huge satellite, hybrid stations, one huge station, synchronous stations, and the previous front's 2-month design cooled to 355 K) plus random designs; seeds run their radiators at 350 K. Then, for each target training time (30, 60, 100, 180 and 365 days), a single-objective GA minimises cost under *days ≤ target* (ε-constraint), started from the front. The best costs agree within ~5 % across seeds (most within 1 %).
- **Readiness**: `--tech flown`, `announced` or `prospective` runs one readiness mode (section 18); by default `optimise` runs flown and announced, each in both verdicts, and writes the four studies to `data/pareto_frontier.json`. The older names remain as aliases (`current` = announced, `near_term` = prospective).

### Grid optimiser (older search)

The Rankings tab now uses the range search of section 30. `web/src/optimiser/grid.ts` is kept for the figures of the docs and runs in ~0.3 s. For each case it tries every accelerator (optionally only chips on sale), solar array, radiator type, launcher (projected 2030s prices optional) and laser terminal (long range for constellations and stations, short-range DWDM for formations), and a size: 10 to 2,400 kW per satellite, or 50 to 250 kW per station cell. Every design is sized to the same fleet compute power (3 to 300 MW), so the cases compare like for like.

- **Cases**: Walker constellation with DiLoCo, Walker constellation synchronous, tight formation (spacing set to just over 3 spans), one assembled station, 2 to 16 stations with DiLoCo.
- **Pass**: the shared verdict (section 21), budget aside: every limit that blocks in the chosen verdict (the heritage switch) ≤ 1, and a training run that can happen inside the fleet's window. The parts tried come from the readiness selector (flown, flown or announced, prospective), auxiliaries included.
- **Ratios**: training days; cost per run = total fleet cost × run length / fleet lifetime; W of compute per k$ of hardware and launch; fleet kg per kW. Near-ties (0.5 %) go to the cheaper run.
- **Known projects** are flown as a fleet of the same power (Walker + DiLoCo, or their formation in synchronous mode), with the model chosen.

## 10b. Several groups in orbit (Orbit tab)

`web/src/orbit/constellation.ts` puts several scenarios in orbit at once. Each group keeps its own engine result (inside-group neighbour distance and bandwidth). Between two groups, the closest pair of nodes (at most 160 per group) is sampled 96 times over two orbital periods; the share of samples within the shorter of the two laser ranges is the contact time. Groups in contact at least 25 % of the time are joined (union-find) and train as extra DiLoCo replicas: their rates add, each rescaled by the replica penalty for the larger total, *f(M)/f(Mᵢ)*. This layer sits on top of the twin engines and is TypeScript only.

## 11. Radiation

Module `radiation.py` / `radiation.ts`, tables in `catalog.json → radiation.environment`, generated once by [`engine/tools/radiation_tables.py`](../engine/tools/radiation_tables.py).

**Environment.** Trapped protons (AP8, solar minimum: the worst case for protons) and electrons (AE8, solar maximum) from NASA's models, through the IRBEM library, averaged over 2,592 points of a circular orbit (the Earth turns under the orbit, so every longitude is visited). Dose in silicon at the centre of an aluminium sphere: each particle loses energy across the shell (Bethe proton ranges, Katz-Penfold electron ranges), then deposits its stopping power. Grid: 400–2,000 km, inclinations 30/53/75/98°, 0.2–100 mm (thicker shields are clamped to 100 mm). Galactic cosmic rays and solar flares are not included.

<!--g:model_dose_table-->

| Dose behind 10 mm Al, 98° (rad(Si)/year) | 400 km | 500 km | 650 km | 800 km | 1,000 km | 1,400 km |
| --- | --- | --- | --- | --- | --- | --- |
| Protons + electrons | ~26 | ~64 | ~180 | ~400 | ~940 | ~3,800 |

<!--/g-->

Check: Google's Suncatcher paper quotes ~150 rad/year at 650 km dawn-dusk behind 10 mm; the tables give ~<!--f:dose_650-->180<!--/f-->. Below ~1,000 km, more than 90 % of the proton dose is received crossing the **South Atlantic Anomaly**, where the inner **Van Allen belt** dips to a few hundred kilometres; from ~1,000 km the orbit is inside the belt over a growing share of its path, and the dose keeps growing ~<!--f:dose_x400-->4<!--/f-->× every 400 km (1,000 to 1,400 km).

**Shielding.** The shield mass per GPU wraps each rack, taken as a cube of the stowed compute volume: 1 kg per GPU is ~7 mm of aluminium on a 72-GPU Rubin rack, plus ~3 mm from the rack, cold plates and satellite skin. High-energy protons go through: from 10 to 30 mm the dose only falls ~40 %. A lower orbit helps far more.

**Total dose.** Lifetime dose × 2 (ECSS radiation design margin) must stay under 2 krad(Si), where the HBM of a commercial AI accelerator started to misbehave under Google's proton beam (no hard failure up to 15 krad). Limit `tid_lifetime`.

**Single-event effects.** In low orbit, upsets come from the same trapped protons, so rates follow the proton dose behind the shield. Per GPU, from Suncatcher's tests (TPU v6e, no public data for NVIDIA parts): one silent data corruption every ~17 rad, one uncorrectable HBM error every ~44 rad, one chip crash every ~5 krad; the host CPU and RAM crash every ~212 rad, one host per two GPUs (NVL72). At 650 km behind 10 mm that is ~10 corruptions and ~4.5 crashes per GPU per year.

**Restarts.** A crash stops the whole synchronous group (the fleet in synchronous training, one node with DiLoCo, one model replica in inference), which rolls back to its last checkpoint. With Young's optimal checkpoint period, the lost share is *√(2 C λ) + λ R + λ_SDC t_step*, with *λ* the group's crash rate, *C* = 30 s to write a checkpoint, *R* = 5 min to restart and *t_step* = 10 s to replay a step after a detected corruption. *C* and *R* are set so that Meta's ground failure rate for Llama 3 (one interruption every ~3 h on 16k GPUs) gives its reported ~90 % effective training time. Useful compute is multiplied by *1 − waste*. Waste grows faster than the group, so useful compute peaks: limit `radiation_restarts` = *d(useful compute)/dN* ≤ 1. For one synchronous station of 100 kW cells with 2.5 kg/GPU, the peak is at ~<!--f:rad_high_mw-->18<!--/f--> MW at <!--f:high_km-->700<!--/f--> km, ~<!--f:rad_600_mw-->33<!--/f--> MW at 600 km, ~<!--f:rad_500_mw-->68<!--/f--> MW at 500 km and ~<!--f:rad_low_mw-->140<!--/f--> MW at <!--f:low_km-->420<!--/f--> km. Uncorrectable HBM errors count as crashes (`uecc_restart_fraction` = 1): the dominant term.

**Solar cells.** The catalogue's degradation per year holds at 600 km SSO and scales with the square root of the dose behind a 0.2 mm cover glass (damage saturates): 2.5 %/year for silicon at 600 km (the catalogue figure), ~<!--f:deg_1000-->6<!--/f--> %/year at 1,000 km, ~<!--f:deg_1400-->13<!--/f--> %/year at 1,400 km.

## 12. Readiness and validation

**Readiness.** Every part in `catalog.json` carries an `evidence` block: `status` (flown, qualified, announced, ground only, concept), a NASA technology readiness level (`trl`, 1-9) and a sentence on what proves it. Every source has a `date` (publication, or `checked YYYY-MM` for live pages). Tests fail if a part has no readiness or a flown part sits below TRL 6.

**Validation bench** ([`web/src/validation/benchmarks.ts`](../web/src/validation/benchmarks.ts), page `/validation`). The engine recomputes quantities that were measured on real spacecraft, without tuning:

<!--g:validation_table-->

| Case | Quantity | Basis | Reality | Engine | Reading (gap) |
| --- | --- | --- | --- | --- | --- |
| ISS | Orbital period | measured | 92.92 min | 92.91 min | match (0 %) |
| ISS | Heat rejected per m² of radiator | measured | 147 W/m² | 145 W/m² | calibrated on this case (−2 %) |
| ISS | Radiator mass per m² | measured | 14.2 kg/m² | 5.0 kg/m² | engine optimistic (−65 %) |
| iROSA (ISS) | Solar power per m² of wing | measured | 246 W/m² | 245 W/m² | calibrated on this case (0 %) |
| ROSA (ISS, 2017) | First bending mode of a roll-out wing | measured | 0.40 Hz | 0.40 Hz | calibrated on this case (0 %) |
| ISS 2A solar wing | First bending mode of an ISS-size wing | measured | 0.060 Hz | 0.063 Hz | match (+5 %) |
| Starcloud-1 | Satellite mass with one H100 | measured | 60 kg | 102 kg | engine prudent (+70 %) |
| Suncatcher M1 | TPUs that can run at once on ~1 kW | measured | 1.0 TPU | 1.4 TPU | match (+41 %) |
| SpaceX AI1 | Radiator area for ~140 kW | announced | 110 m² | 163 m² | engine prudent (+48 %) |
| Solar Open 102B (2026) | Training tokens per second per GPU | training | 7,200 tok/s | 18,750 tok/s | engine optimistic (+160 %) |
| NVIDIA fleet (2026) | MFU of well-tuned large training runs | training | 35 % | 30 % | match (−14 %) |
| Decoupled DiLoCo | Bandwidth for data-parallel sync across 8 sites | training | 198 Gbit/s | 200 Gbit/s | calibrated on this case (+1 %) |
| Decoupled DiLoCo | Bandwidth with DiLoCo across 8 sites | training | 0.84 Gbit/s | 0.70 Gbit/s | match (−17 %) |
| TBIRD / Starlink | Laser link rate | training | 200 Gbit/s | 100 Gbit/s | engine prudent (−50 %) |

<!--/g-->

The table is generated from the bench (`npm run figures`); what each gap means is on the [Validation page](https://orbital-ai-datacenter.vercel.app/validation). For instance, the 5 kg/m² radiator is the honeycomb target, a ground prototype; the ISS panels (`iss_heritage`, 14.2 kg/m²) are in the catalogue too, and every published design flies them. A test pins each verdict, so a change to the engine or the catalogue that flips one has to be deliberate. The three searches read their parts from the `status` of each part through the readiness modes of section 18 (flown, flown or announced, prospective), and the Optimiser tab has a readiness selector.

## 13. Test in orbit (time domain)

The steady-state engine sizes each part for the worst orbit. The `/mission` page (TS only, `web/src/mission/simulate.ts`) then flies the design. Catalogue parameters in `mission`.

- **One orbit, every 30 s.** Eclipse centred on the anti-sun point, length from the orbit. In sunlight the arrays (`array_bol x age x PMAD efficiency`) feed the load and recharge the battery (round-trip loss); in eclipse compute drops to `eclipse_load_fraction` and the battery carries the bus. Compute stops when the charge reaches `capacity x (1 - DoD) + safe-mode reserve`; below `capacity x (1 - DoD)` housekeeping browns out.
- **Radiator temperature** from one lumped thermal mass, `C = 900 J/kg/K x (radiators + loop + 30 % of compute and host)`: `C dT/dt = Q - A x faces x (eps sigma T^4 - absorbed)`, with the absorbed flux halved in eclipse (Earth infrared only). GPU junction = radiator + loop dT scaled by the heat flow. Four orbits are run and the last one is shown, so the cycle has settled.
- **Life, month by month** to 1.5x the design life: arrays lose `solar_degradation_per_year`; the battery loses `fade_per_1000_cycles` per 1,000 eclipses (ISS Li-ion target: 60,000 cycles); dose builds up at the orbit's rate (x2 design margin vs. HBM tolerance); propellant runs down at the drag rate; expected 1-10 cm debris hits add up. Each month replays one orbit to get the compute delivered, times the share of GPUs still alive (section 15); the radiator coating darkens linearly to its end-of-life absorptance. The chart adds *GPUs lost* (100 % = the 25 % the end-of-life rule allows) and an event when fewer than 75 % of the slots still compute.
- **Decay without thrust:** `da/dt = -rho sqrt(mu a) Cd A_frontal / m`, integrated down to 200 km. A design without thrusters ends at re-entry.
- **Finding fed back to the engine:** the first runs showed every battery falling short within weeks, because the engine sized packs for day one. Both engines now size the pack for its end-of-life capacity (`battery.eol_share`).

## 14. Assembled satellites (Satellites tab, past one launch)

The Station builder (TS only; `web/src/assembly/fromScenario.ts` decides when; the old `/assembly` and `/station?mode=assembly` links open a 1,600-GPU design; `web/src/assembly/model.ts`, catalogue block `assembly`) replaces "N identical cells" with specialised modules on a straight truss: compute (GPUs, hosts, cold plates), power (wings, battery, PMAD), radiators, core (avionics, CMGs, thrusters, propellant), laser links, or a self-contained cell. Each module adds 15 % frame and one IDSS-class port (330 kg).

- **Lines.** Along each truss segment the engine sums what crosses it. Power cables (aluminium, DC, go and return) are sized at a current density J: `mass = 2 rho L P / (V J) x harness`, `loss = 2 resistivity L J / V` (1 kV, 2 A/mm²). Cooling lines carry single-phase ammonia: flow `Q / (cp dT)`, bore from 2 m/s, mass of fluid plus tube, pump power from the Darcy pressure drop.
- **Truss.** Square truss of four longerons: `kg/m = 4 A rho x bracing`, `EI = E x 4 A (w/2)^2`; bending capacity `2 w x min(yield, Euler buckling over one bay)`.
- **Everything is a satellite.** The site shows one distinction only: a satellite fits one launch, or it is assembled in orbit over several. There is no separate mode: the builder keeps the same controls. When a design no longer fits one launch (mass or stowed volume over the launcher, Starship V3 by default) or its wings stay too soft even with 8 of them (stiffness falls about as 1/L, the ISS flies eight), it is assembled in orbit instead (`fromScenario.ts`). Designs saved as N docked modules (the engines' `node.type = "station"`) open as one satellite with all their GPUs. The same choices (GPU and count, shielding, solar cells, radiators, temperature, orbit, launcher, laser terminals, power conditioning, battery, thrusters) become compute modules as large as still fit one launch, each with its own power and radiator segments, interleaved on a truss. Each truss carries as many compute modules as keep its first bending mode above the 10 mHz floor (from one module to two the mode rises, the core moving from the end to the middle); if even the shortest truss is too soft, the compute modules shrink. The modules are then spread over as many parallel trusses as needed (no fixed count; identical trusses are built and evaluated once), joined at their cores by a cross truss and spaced by two wing spans plus margins. Radiators run no warmer than the GPU junction allows once the fluid line to the radiator segments warms by its ΔT (20 K, half of it seen at the junction): an assembled design whose own radiators sat at the limit gets slightly cooler, bigger radiator segments, and the page says so. The station's checks keep the worst truss; mass and span count the whole station.
- **Cross truss.** Its first bending mode is shown as a marker (`cross_truss_mode`, not blocking): Rayleigh, each half cantilevered from the middle, every parallel truss a point mass at its core, same truss section. With the 3 m CFRP truss it falls under the 10 mHz floor past about 7 MW of compute. It does not block because this one-beam layout is a pessimistic guess (a braced grid of trusses, or a deeper cross truss, is stiffer) that nothing validates, while the engine bounds the same assembled satellite by its span (√area ≤ 800 m, a design threshold), an optimistic proxy that lets through 15 to 77 MW. Point 13 of the roadmap replaces both with one modal model of the whole station. Every published pick opens in the builder with no blocking check (`web/src/assembly/consistency.test.ts`); the beyond-heritage picks (15 to 60 MW) show the cross-truss marker exceeded.
- **Sizing each truss** (`recipe.ts`): the power and radiator segments are sized so supply covers demand and the radiators reject the heat (3 % margin), each wing is split into pairs until it clears the stiffness floor, up to 4 pairs (8 solar wings, the wing rule of section 20) on a power segment; a compute module whose solar array needs more wings than that gets more power segments beside it, sharing the array. Radiator panels are not solar wings: their pairs are not capped (their stiffness is checked on its own). The core gets enough Hall thrusters for drag and the gyroscopes are sized for the attitude.
- **Wing rule** (`solar_wing_count`): the most-winged module (a power segment's wings, or a self-contained cell's own) against `limits.max_solar_wings`; reaching 8 is allowed (a cap), more blocks. Only an older design asking for more wings a segment exceeds it: it still opens, and the check shows.
- **Mounting, as on the ISS.** Power and radiator modules are truss segments: an ORU pallet bolted on one face of the truss (as wide as the truss, at least 1.6 m deep, no longer than 90 % of the fairing or its wings), wings on 1.2 m masts off the truss's two other faces. Compute, core and laser modules are cylinders (radius 2.9 m, within the fairing) berthed end-on to a port on the truss face, axis pointing away from it; a compute module is at least long enough for its ground-size NVL72 racks lying radially, and every docked module at least 3 m.
- **Spacing along the truss.** Modules keep their order and only need truss length clear of what they would hit (footprint + 2 m): segments hit each other through their wings; a docked module hits what sits on its own side (other docked modules, a pallet), so it can berth across from a segment, between its wing masts (the wings start beyond its radius). A self-contained cell hits everything; its radiators open along the truss, edge-on to the sun, so they only have to clear the previous module on the same side: cells alternate sides.
- **Centre of mass and inertia** from module bodies (offset on their side), wings (rods), truss and lines.
- **First bending mode:** Rayleigh, each half cantilevered from the core, mode shape `1 - cos(pi x / 2a)`, modules as point masses. Wings keep the stiffness law of section 4.
- **Attitude:** quarter-orbit momentum (x2) from drag and light pressure off the centre of mass, plus the gravity gradient at 1° when flown inertially; a truss pointing at Earth (dawn-dusk orbits) is held by the gradient instead. Core CMGs are auto-sized unless set.
- **Docking / berthing:** the core first, then modules outward. Each arrives at 0.1 m/s (IDSS docking) or 1 cm/s (robotic berthing); the attenuators stop it over 15 cm. The force times its distance to the built centre of mass bends the truss; the angular momentum goes to the gyroscopes already there.
- **Launch:** each module in one piece (mass, stowed length vs fairing), quasi-static 6 g axial (Falcon 9 guide).
- Finding (presets at <!--f:asm_mw-->3.4<!--/f--> MW since the 0.06 Hz wing floor, Dec. 2026): berthing each compute module across from a radiator segment, next to its power segments, keeps lines to ~<!--f:lines_pct-->0.7<!--/f--> % of the mass (~<!--f:truss_dist_m-->475<!--/f--> m of truss, first mode <!--f:distributed_mhz-->12.7<!--/f--> mHz); grouping modules by kind makes cables ~<!--f:cable_x-->3<!--/f-->× and cooling lines ~<!--f:pipe_x-->9<!--/f-->× heavier, and the first mode falls to <!--f:grouped_mhz-->6<!--/f--> mHz, under the truss floor. At equal compute, specialised modules come out about as heavy as self-contained cells (the frames and ports offset the shared parts). Wings held at 0.06 Hz need many short pairs, which lengthen the truss: at 4.5 MW the interleaved station fell to 7.8 mHz, so the presets were scaled down. The truss keeps a 0.01 Hz floor (`limits.station.min_truss_mode_hz`); the wings use the 0.06 Hz one.
- **3D view.** The page draws the station at real size from the same numbers: lattice truss (longerons, battens, diagonals per bay), pallets with battery ORUs and pumps, wings on masts with their rotary joints, module shells berthed end-on with a quarter cut away, NVL72 racks lying radially inside compute modules, cables and ammonia lines sized per segment. A truss pointing at the Earth hangs vertically; flown inertially it lies along the track.

## 15. Wear over the lifetime

Before 16 Dec. 2026 the engine judged every design new, except the arrays (%/yr), the battery (per cycle) and the dose (yes/no at end of life). Both engines now follow the wear of the parts (`reliability.ts` / `reliability.py`, catalogue block `reliability`, review in `docs/LIMITES-ET-SOLUTIONS.md`).

- **GPU deaths.** Failure rate of a powered GPU: *λ(t) = λ₀ × AF_T × (1 + Ḋ t / D_HBM) + λ_SEL*. *λ₀ = 4 %/yr* (approx.: ~4.75 %/yr at 92 °C and 150 rad/yr, the middle of a 3-12 %/yr scenario built from ground interruptions, Meta and Delta, and Turyshev's design assumption of 0.12/yr per 5 kW cartridge; nothing has been measured in orbit). *AF_T = exp(Eₐ/k_B × (1/365 K − 1/T_j))*, Eₐ = 0.7 eV (TI SPRABX4): ×2 every ~10 °C. The dose term doubles the base rate when the dose reaches the HBM tolerance (2 krad). The junction used is the end-of-life one.
- **Latch-up** from galactic heavy ions: 3 % per GPU-year without protection in a polar orbit (estimate, range 1-10 %), scaled by inclination (×0.1 at 0°, ×0.5 at 52°, ×1 at 90°), ×0.05 with a current-limit cutoff (`latchup_protection`, on by default).
- **Spares and servicing.** `spare_gpu_fraction` flies powered-off GPUs (mass, volume and price, no power); they wear at a quarter of the base rate and cannot latch up, and fill each empty slot at once. `maintenance: "robotic"` brings every slot and spare back at each resupply (2 a year) and costs robots (3.5 per MW, at least 2 per node, 300 kg and 15 M USD each, 10 %/yr of them replaced, after Turyshev 2026) plus each replaced GPU and host and its launch (+50 % packaging). The slots filled are integrated in 240 steps per life (exact integral of λ over each step), up to 1.5× the life for the Orbit page (`reliability.curve`).
- **What it changes.** Training time averages the slots filled over the run. Laser terminals fail at 5 %/yr, so the link bandwidth limit (and the training rate) uses the terminals alive at end of life. Cost per MW over 20 years is amortised over min(life, economic life = 5 years), and `cost_usd.per_useful_mw_20y` divides it by the average share of GPUs alive; the site's "cost per MW vs ground" uses that one.
- **New limits.** `eol_capacity` (≥ 75 % of the slots still computing at end of life), `latchup` (≤ 1 % of the GPUs a year), `ao_erosion` (atomic oxygen: the O share of the drag atmosphere, 80 %, × 7.7 km/s × Kapton yield 3×10⁻²⁴ cm³/atom × 1 % through protective coatings; at most half of a 25 µm film over the life), `thermal_cycling` (solder fatigue, Coffin-Manson: 2,000 cycles at 165 K, exponent 2, Miner's sum ≤ 1; one cycle per eclipse, during the eclipse season of a dawn-dusk orbit; the swing is the radiator's cool-down over the eclipse with time constant *C / (4 ε σ T³ A)* plus the cold-plate drop) and `obsolescence` (soft: physical life longer than the economic life).
<!--results-->

- **Findings.** The reference satellite keeps ~<!--f:wear_eol-->79<!--/f--> % of its GPUs after 5 years (<!--f:wear_mean-->89<!--/f--> % on average), so the honest cost per working MW is ~<!--f:wear_useful-->12<!--/f--> % higher than per installed MW. The previous optimum pushed radiators to 363 K (junction 105 °C): its GPUs died ~2× faster and only ~64 % were left after 5 years. Now the optimiser's picks trade a cooler junction (<!--f:pick_junction_c-->98–99<!--/f--> °C) and <!--f:pick_spares-->1.1–5<!--/f--> % spares against radiator area. Cold spares are the cheapest fix: 25 % more GPUs keep ~<!--f:spare25_eol-->100<!--/f--> % of the slots filled at end of life for ~<!--f:spare25_cost-->5<!--/f--> % more cost, and lower the cost per working MW by ~<!--f:spare25_useful-->6<!--/f--> %. With Turyshev's figures (3.5 robots per MW), robotic servicing costs ~+<!--f:robot_node_pct-->40<!--/f--> % on a <!--f:robot_node_mw-->5<!--/f--> MW node (+<!--f:robot_ref_pct-->150<!--/f--> % on the 100 kW reference satellite, which still needs 2 robots), so it never beats spares over a 5-year life; it only makes sense to stretch the life or swap in newer GPUs.

<!--/results-->

- **Atomic oxygen.** Below ~420 km it erodes the protected array films close to the limit.

## 16. Precision and sensitivity (review of 16 Dec. 2026)

**How the figures were checked.** [`engine/tools/sensitivity.py`](../engine/tools/sensitivity.py) moves every number of the catalogue by ±25 %, one at a time, and measures how much nine headline outputs move (elasticity *d ln output / d ln figure*). Of ~700 figures, about 25 move an output by more than 0.05; those were checked against sources first. It then moves the most uncertain hypotheses to the ends of what the sources allow.

**What the review changed.**

| Figure | Before | After | Evidence | Effect |
| --- | --- | --- | --- | --- |
| Wing stiffness law | 0.1 Hz at 12.5 m, *f ∝ 1/L²* (design requirement) | 0.40 Hz at 4.83 m, *f ∝ 1/L* | ROSA on orbit 0.40 Hz; ISS 2A wing 0.060 Hz measured, law 0.063 Hz | one satellite's stiffness wall ~140 kW → ~3.3 MW at the old 0.01 Hz floor |
| Stiffness floor | 0.01 Hz (estimate), 2 wings | 0.06 Hz, up to 8 wings | ISS wings 0.060 Hz, the softest large wings flown; NASA studies ask 0.05-0.1 Hz | one satellite's first physical wall ~360 kW (8 wings) |
| Atmosphere | exponential, 1×10⁻¹² at 550 km, H = 65 km | NRLMSIS 2.1 table, F10.7 = 200 | the exponential was right below 600 km, 2× too thin at 700 km, 9× at 1,000 km | drag, propellant and atomic oxygen above 600 km; no headline moves |
| Falcon 9 price | 3,000 USD/kg | 4,200 USD/kg | 74 M USD list (2026) / 17.5 t reusable | Falcon 9 designs cost ~20 % more per MW |

**Precision against real cases** (page `/validation`, section 12). Geometry (ISS period), the training arithmetic (MFU, DiLoCo bandwidth) and wing stiffness extrapolated 6× in length (ISS wing, +5 %) land within ~15 % without fitting. Radiators are the weak point: the ISS radiators reject 147 W/m² where the engine gives ~95 (end-of-life coating, 280 K), and SpaceX announces 110 m² for AI1 where the engine sizes ~150 m². Both point the same way: the 250 W/m² absorbed per face is a face looking at the Earth; a panel flown edge-on to it sees ~60-120 W/m², which would cut radiator area by up to ~25 % at 350 K. It is kept as the prudent side. Small demonstrators come out heavy (Starcloud-1 +70 %).

**Plausible ranges** (each hypothesis at the ends of its range; *combined* takes them as independent, in log-quadrature, so it is a rough 1-σ-like band):

| Output | Engine | Drivers (range) | Combined |
| --- | --- | --- | --- |
| Reference satellite, kg/kW | 42 | wing W/kg (38-46), radiator kg/m² (40-45), GPU power (40-44) | 37-48 |
| Reference satellite, cost per MW vs ground | 5.8× | launch price (4.1-7.5), GPU failures (5.7-7.1), ground cost (5.1-6.8) | 3.9-8.6× |
| One satellite, first physical wall | 364 kW (8 wings) | stiffness floor 0.1 → 0.03 Hz (130-450, capped by the Falcon 9 mass), measured wing stiffness ×0.7-1.4 (180-450), law 1/L → 1/L^1.5 (100-364) | 60-490 kW |
| Station, ISS mass marker (does not block) | 9.1 MW | wing W/kg, radiator kg/m² | 7.8-10 MW |
| Station, radiation restarts wall (700 km) | 18 MW | radiation error rates ÷3-×3 (6.5-40) | 6-41 MW |
| Station, span wall | 72 MW | the 800 m span itself (elasticity 2) | set by that estimate |
| Hybrid 6 × 6 MW, GPT-6 class | 221 days | MFU (184-372), radiation errors (193-348) | 176-441 days |

What it means: the *ranking* of the walls is robust (wing stiffness and launch mass first, then radiation, then span), but three single figures carry most of the doubt: the stiffness of big wings, floor and law together (one satellite: ~100 to 450 kW), the radiation error rates of NVIDIA parts, measured only on a Google TPU (radiation wall ÷3 to ×2), and MFU in orbit (training time ×0.8 to ×1.7). The span limit of a station (800 m) is an order-of-magnitude estimate with an elasticity of 2. Debris flux, atmosphere and battery figures barely move any headline output. The site's sensitivity chart and Assumptions sheet use the same ranges (`web/src/engine/assumptions.ts`).

## Known simplifications

- Circular orbits, no J2 drift in the 3D view, cylindrical shadow.
- Body-mounted radiators are capped at 4 × V^(2/3) (four side walls of a cube the size of the packed bus); real buses vary in shape.
- Single-law stiffness fitted on two flown wings (ROSA, ISS); real wings depend on boom design and tension, and the 0.06 Hz floor is what has flown, not a proven minimum.
- Radiators absorb a fixed 250 W/m² per face (Earth infrared and albedo on a nadir-facing face). A panel flown edge-on to the Earth sees ~60-120 W/m²: the engine may oversize radiators by up to ~25 % at 350 K (section 16).
- Costs are order-of-magnitude (GPU list prices, 1,000 USD/kg bus, 3 %/year operations).
- Debris flux is a coarse table to recalibrate with ESA MASTER.
- Radiation: AP8/AE8 are static 1970s-era models (AP9/AE9 give somewhat different numbers); no solar flares; cosmic-ray latch-up is a single estimated rate scaled by inclination (no public heavy-ion test of a recent GPU); single-event rates come from one Google TPU test and are applied to NVIDIA parts; sphere shielding geometry.
- Wear: GPU failure rates in orbit are a scenario (3-12 %/yr), not a measurement. Pumps, switches, power units and terminals other than lasers are assumed redundant; restarts after radiation crashes are not counted as thermal cycles; atomic-oxygen erosion uses the drag atmosphere (near solar maximum).
- No cost for in-orbit assembly beyond the 12 % structure overhead.

## 17. Kinds of constraint and the two verdicts (Dec. 2026)

Every limit the engine emits has a **kind** in `data/catalog.json` (`rules.limits`), and the kind says in which verdict it blocks a design (`rules.constraint_kinds`). An engine test fails if a new limit has no entry. `soft` (shown as a marker in the default view) now just means "does not block in the default verdict".

| Kind | Blocks in | Limits |
| --- | --- | --- |
| Physical relation | both verdicts | power supply, battery energy, ADCS momentum, body radiator area, launch mass and volume, junction temperature, thermal cycling, radiation restarts, laser bandwidth and range, model fit |
| Design threshold (from tests or flight) | both verdicts | wing and radiator stiffness (0.06 Hz), wing count, propellant fraction, dose (×2 margin), GPUs alive at end of life, latch-up, atomic oxygen, station span, formation spacing |
| Flight-experience marker | heritage only | deployed area (ISS arrays), assembled mass (ISS) |
| Economic or programme | both verdicts | launch cadence, budget, training window |

Exceptions, each with its reason in the catalogue: **debris hits per satellite** and **modules lost to debris** are design thresholds that block only in the heritage verdict (they count impacts and replacements, not failures; unchanged from before). **Obsolescence** never blocks, in either verdict: the cost is already spread over the economic life only, so flying longer is allowed. *Change:* it used to block in the heritage verdict.

The two verdicts: **beyond heritage** (default since 16 Dec. 2026) blocks on physics, design thresholds and programme constraints; **heritage** also blocks on the flight-experience markers and the debris markers. The limit sheet of the simulator shows each limit's kind and where it blocks.

## 18. Readiness of the parts (flown, announced, prospective)

Each part carries `evidence.status` (flown, qualified, ground, announced, concept). Three **readiness modes** (`rules.readiness`) say which statuses a design may use:

| Mode | Statuses allowed | What it means |
| --- | --- | --- |
| Flown | flown | Every part, or this exact product family, works in orbit today |
| Flown or announced (default) | + qualified, announced | Flight hardware not yet flown in this use, and products announced for space (Rubin space module, first flight planned 2027) |
| Prospective | + ground, concept | Ground-only products and design targets from studies: an extrapolation |

The mode applies to every part a design flies, auxiliaries included (GPU and its host, cells, radiators, battery, power electronics, attitude control, avionics, downlink, lasers, thrusters, launcher) and to the cooling loop. The structure (25 % of the rest) is a modelling rule, not a part: it applies in every mode. A custom part with no evidence counts as a concept. The 200 t Starship price (`future_200`) is a price scenario, not a vehicle: the optimisers leave it out, and the grid's "2030s launch prices" switch adds it on purpose.

To make the flown mode searchable, two flown parts were added (values marked approx.):

| Part | Values | Source | Uncertain |
| --- | --- | --- | --- |
| `pmad_100v`: 100 V regulated bus, GEO class | 91 % efficient, 4 kg/kW, 4 L/kW, 3,000 USD/kW | Airbus PSR 100V datasheet (23 kW, 54 kg regulator; Alphabus, E3000, Galileo), Aug. 2023, plus distribution estimate | all four (the regulator alone is ~2.3 kg/kW; harness and distribution are estimated) |
| `xr5_xenon`: 4.5 kW Hall thruster (L3Harris XR-5), xenon | 290 mN, 1,800 s, 25 kg, xenon 1.6 kg/L, tanks 10 % | L3Harris electric propulsion sheet (1-4.5 kW, 117-290 mN, 1,670-2,020 s, TRL 9), June 2026 | Isp at this power, stored density, tank fraction |

With flown parts only, the merchant GPU is the H100 (one flies on Starcloud-1). Every preset is **prospective**: they all use the honeycomb radiator (a ground prototype), and Suncatcher its short-range DWDM link. The landing page states the readiness of the design it shows (the 60-day pick is "flown or announced": Rubin, Vera host, high-voltage bus and silicon cells are not flown).

## 19. Training window and renewals

A training run needs every node: it starts once the last one is launched and must end before the first one retires.

`window (days) = 365.25 × max(0, lifetime × (1 + renewals) − launch years)`, `ratio = training days / window`

- Kind: programme (blocks in both verdicts); grows with the fleet but is not a scaling wall. No limit when the model cannot train at all.
- `renewals` (scenario field, default 0): funded replacements of the whole fleet at end of life. Each one is paid: total cost × (1 + renewals), and the cost is amortised over min(lifetime, economic life) × (1 + renewals).
- Assumes the run needs the whole fleet from start to finish; an elastic run could start on part of it (not modelled).
- Effect: 64 of the 319 designs of the previous published front (31 heritage, 33 beyond heritage, recomputed with today's engine) trained longer than their fleet lives, up to ~21,800 days; none in the new front. In the grid optimiser (5 fleet sizes × 14 models × 5 cases, default query), 4 of 263 winners were past the window; none now, and 61 of 3,184 feasible candidates are now blocked. `biggest_starship` (one satellite, GPT-6 class in 2,730 days against a 1,812-day window) is now blocked by it too.

## 20. Solar wings per satellite

`solar_wing_count`: wings on one satellite (on each module of an assembled satellite) against `limits.max_solar_wings` = 8, the ISS count, the most winged spacecraft. Kind: design threshold, blocks in both verdicts; not a scaling wall. Eight is what has flown, not a structural maximum: a dedicated bus could carry more, at a mass and complexity the model does not count. The scaling walls grow a satellite with exactly eight wings; both NSGA-II searches pick 2 to 8 wings (was 2 to 12); the builder's slider stops at eight (an older design with more still loads and shows the limit). The `biggest_starship` preset now flies 8 wings (was 12) with the same 836 GPUs: its wings are 2.5× too soft (was 2.1×), so it still has to be assembled in orbit. Every pick of the new front sits at eight wings per module. Reaching eight is allowed: the limit is a cap (`cap: true` in `catalog.rules.limits`), so a satellite at exactly eight wings is not shown as "near a limit"; it sorts below the other limits until a ninth wing exceeds it (`closeness()` in both engines). The assembled builder applies the same rule to each power segment (section 14): a compute module that needs more solar area gets more power segments, not more wings.

## 21. One verdict for the three searches

The grid optimiser, NSGA-II in the browser and NSGA-II in Python call the same verdict (`web/src/engine/rules.ts`, `engine/src/orbitalsim/rules.py`): feasible = no blocking limit of the chosen verdict above 1 and a training run that can happen; violation = sum of the blocking excesses (10 per non-finite ratio, +10 if the run cannot happen). `orbitalsim reference` writes the Python verdicts of the presets, the project designs and 40 designs decoded from the announced design space (half feasible, standard-library generator, seed 7) in both verdicts; a TS test checks the engine, the grid and NSGA-II return the same feasibility and blocking limits.

What still differs is the objective, on purpose: the grid ranks feasible candidates by one metric (days, run cost, W per k$ or kg/kW) over catalogue combinations sized to a fleet power; NSGA-II in the browser minimises cost and training time (2 objectives); NSGA-II in Python adds a third, the margin (worst ratio among the scaling limits that block in the verdict, programme limits aside), then polishes the cheapest design under 30, 60, 100, 180 and 365 days with a single-objective GA. The published front (`data/pareto_frontier.json`) holds four studies: flown and announced parts, each in both verdicts (`orbitalsim optimise --tech` picks one). The one-year target was added because no flown-parts run within $100 B ends in 180 days: the fastest takes ~280 days.

## 22. Provenance of each value

Section 18 rates a part; this rates each of its numbers. Every numeric value of `data/catalog.json` (534 today; a numeric array such as a table of points counts as one; `year` and `trl` are labels, not values) has one of five statuses, defined in `rules.provenance`:

| Status | Meaning |
| --- | --- |
| measured | Read from a datasheet, a test or a flight of hardware that exists, or a measured physical constant |
| announced | Published by the maker for a product or a flight not yet delivered or checked by others |
| extrapolated | Derived from measurements of a related item, or scaled beyond what was measured |
| estimated | An estimate or a model output when nothing better is published |
| speculative | A scenario or a target with no product or measurement behind it |

A part or block may carry a `provenance` map: field (or dotted sub-path, or `*` for the whole part) → `{status, source, date, note}`, with `source` a key of `sources` and `date` as `YYYY` or `YYYY-MM`. When an entry gives no date it takes its source's; a source dated "checked 2026-12" gives a check date, not a publication date, and the sheet says "checked". The status of a value is the first rule that applies:

1. the value belongs to a custom part (`custom: true`): `estimated`, whatever part it started from;
2. an explicit entry, innermost part first: the exact field, else the longest dotted prefix, else `*`;
3. the field (or a prefix of it) is in the part's `approx` list: `estimated`;
4. the part's readiness (`evidence.status`): flown, qualified or ground → `measured`, announced → `announced`, concept → `extrapolated`;
5. the section: `physics` → `measured`, `models` → `announced`;
6. otherwise `estimated`.

Explicit entries cover the values the verdicts lean on most: accelerator compute, memory, power, price and radiation tolerance; wing specific power and stiffness; radiator areal mass and emissivity; launcher payload, price and cadence; laser-link rates; DiLoCo efficiency; the error-restart assumption; GPU failure rates; the wing-stiffness and wing-count limits; the atmosphere, drag and debris tables; the hypothetical model classes (speculative throughout). Today 136 values resolve through an explicit entry and 428 through the defaults (260 `approx`, 72 readiness, 45 section, 51 fallback), for 104 measured, 48 announced, 49 extrapolated, 337 estimated and 26 speculative. Most estimated values are the catalogue's own `approx` flags (260): host, battery, power-electronics, attitude-control, avionics, downlink, thruster, cooling-loop and assembly figures scaled from heritage hardware, the models' training assumptions (tokens, MFU, memory per parameter, FP4 share) and the reliability rates. The 51 fallbacks are settings with no source of their own: some limits, mission and reliability parameters, and the 30 ranges and loadings of the uncertain assumptions (§24).

The rule is resolved by one function in each engine, `web/src/engine/provenance.ts` and `engine/src/orbitalsim/provenance.py`; both test suites check the same 30 cases (`data/provenance_cases.json`), that every value resolves, and that every explicit entry names an existing value, a known status and source and a valid date. The labels change no number: the engines never read them. The Components page shows the status beside each value of a part's sheet and of the per-kW systems, the source, date and note under the values that have their own entry, and the counts of the whole catalogue under the page title; a card marks with ≈ the values that are estimated or speculative.

## 23. Versions and traceability

Every result says which assumptions it was computed with:

- **Catalogue version**: the `version` string of `data/catalog.json`, bumped by hand when the catalogue's structure or a family of values changes. Each bump gets an entry in [ASSUMPTIONS-CHANGELOG.md](ASSUMPTIONS-CHANGELOG.md) (a test checks it), with the published figures that moved.
- **Catalogue fingerprint**: the first 12 hex digits of the SHA-256 of the catalogue in canonical JSON (keys sorted, no whitespace, numbers written as JavaScript writes them, so `1.0` and `1` or `1e-6` and `0.000001` give the same text). The TypeScript (`web/src/engine/version.ts`) and Python (`engine/src/orbitalsim/version.py`) twins give the same value: both test suites hash the same fixture, and the TS suite compares its fingerprint with the one `orbitalsim reference` writes. Any edit of the file changes it, sources and comments included. In the browser it is taken at build time from the file as published, because custom parts and the assumption sliders change the live catalogue.
- **Engine version**: `web/package.json` for the site and its TypeScript engine, the `orbitalsim` package version for Python.

Where the stamp goes: design files (version 2: `catalog`, `engine`, the assumption sliders that were moved, the custom parts the design uses; version 1 files still import), CSV exports (a "computed with" section), shared `#s=` links (the fingerprint under `_c`; older links open as before), `data/reference_results.json` and the optimiser front (`catalog_version`, `catalog_fingerprint`, `engine_version`). When a design file, a link or the published front was computed with another fingerprint than the catalogue in use, the page says so in one line: its figures are recomputed with today's catalogue and may differ from the ones it was shared with. `uv run orbitalsim version` prints the current stamp.

## 24. Monte-Carlo over the uncertain assumptions

The thirteen assumptions of the sensitivity chart and the Assumptions sheet are data: `uncertainty.knobs` in `data/catalog.json`. Each knob is a multiplier on the catalogue (1 = the catalogue as written) with a plausible range `low`-`high`, a slider range, and its targets: the catalogue values it scales (`launchers[].usd_per_kg`, `gpus[].see.*_rad_per_event`, the atmosphere and debris tables…), each by the knob (`mul`) or by its inverse (`div`, for the radiation dose per error: more errors means fewer rad between two). One function in each engine applies a set of multipliers, `applyAssumptions` (`web/src/engine/assumptions.ts`) and `apply_assumptions` (`engine/src/orbitalsim/assumptions.py`), always from the base values, so a second application does not compound.

| Knob | Range | Scales |
| --- | --- | --- |
| Launch price | 0.5-1.5 | $/kg of every launcher |
| Solar specific power | 0.8-1.3 | W/kg of every wing |
| Wing stiffness | 0.7-1.4 | first-mode frequency of every wing |
| Stiffness floor | 0.5-1.67 | minimum first mode the station requires |
| Radiator areal mass | 0.7-1.5 | kg/m² of every radiator |
| Accelerator price | 0.7-1.5 | price of every accelerator |
| Radiation errors | 0.33-3 | error rate (inverse of the dose per error) |
| Laser-link rate | 0.5-2 | Gbit/s of every terminal |
| MFU | 0.6-1.2 | model FLOP utilisation of every model |
| Absorbed flux | 0.4-1.1 | flux each radiator face absorbs |
| GPU failures | 0.75-3 | base failures per GPU-year |
| Atmosphere | 0.1-1.7 | density table (solar minimum to maximum) |
| Debris flux | 0.33-3 | 1-10 cm debris flux table |

**Distribution.** Each knob is drawn log-triangular on [low, high] with its mode at 1: the logarithm of the multiplier is triangular on [ln low, ln high] with its peak at 0. The catalogue value stays the most likely, the range bounds it, and halving and doubling weigh the same. This is a modelling choice for ranges that are judgements, not a distribution fitted to data. The ranges and loadings are this project's estimates (provenance `estimated`, §22).

**Correlations.** Knobs in a group share a latent normal factor g: each draws z = λ·g + √(1 − λ²)·e, with e its own normal, and u = Φ(z) is passed through the log-triangular inverse. Two knobs of a group correlate by about λ₁λ₂ (in rank). Two groups:

- *How electronics fare in orbit*: radiation errors 0.7, GPU failures 0.7 (≈ 0.49). Neither is measured for data-centre GPUs in orbit, and the same unknowns (parts quality, shielding, thermal stress) push both the same way.
- *Solar activity*: atmosphere 0.8, debris flux −0.4 (≈ −0.32). A high solar cycle inflates the atmosphere, which also clears small debris faster.

The other knobs are drawn independently.

**Draws.** `monteCarlo` (`web/src/engine/montecarlo.ts`) and `monte_carlo` (`engine/src/orbitalsim/montecarlo.py`) use the same generator, mulberry32 seeded with an integer, and the same Box–Muller normals (u₁, u₂ → √(−2 ln(1 − u₁))·cos 2πu₂). Each draw takes one normal per group, in catalogue order, then one per knob, in knob order; Φ is the Numerical Recipes `erfcc` approximation (error below 1.2·10⁻⁷). A seed gives the same draws in both engines: `data/reference_results.json` holds 40 draws of three presets with seed 1, which the TypeScript suite matches to 10⁻⁹ on the multipliers, 10⁻⁶ on the outputs, and exactly on the verdicts. The draws apply on top of the catalogue in use, so in the browser on top of the visitor's own sliders and custom parts.

**Outputs.** Each draw re-runs the whole engine and keeps the training days, the total cost, the node power, the share of time lost to radiation restarts, whether the verdict holds (in the chosen mode, flown parts only or beyond heritage) and the ids of the limits that block it. The summary gives P5, P25, P50, P75 and P95 of each output (linear interpolation; a draw whose training never ends counts as infinitely long, and a quantile that falls on it is shown as "—"), the share of draws that pass, optionally within a deadline in days, the share of draws each limit blocks, and for each output the knobs ranked by Spearman rank correlation with it.

`uv run orbitalsim montecarlo <preset or design file> --n 500 --seed 1 [--mode heritage] [--deadline 60] [--json out.json]` prints that summary; 500 draws of the 100 MW station take about 0.05 s in the TypeScript engine and 0.3 s in Python.

**What it says and does not say.** The share of passing draws is a frequency under these ranges and this distribution, not the probability that a real design works: it moves with the ranges, which are judgements. It shows which designs hold across the plausible range and which rest on the optimistic end, and the Spearman ranking shows which assumption to measure first. Limits: thirteen knobs only (the other values stay fixed, including the provenance-`estimated` ones), no time dependence (a draw is one world for the whole mission, not a year-by-year walk), Φ to about 10⁻⁷, and a log-triangular shape that has no tail beyond the range.

**Where the ranges are shown.** The results panel computes the summary lazily (500 draws, a moment after the design settles) and shows, for training time, total cost and time lost to radiation, today's value, P5–P95, the median and the knobs with |ρ| ≥ 0.15 with their sign. For a single satellite it also redraws the first scaling wall (§ scaling walls), which costs ~6 ms a draw: `wallMonteCarlo` / `wall_monte_carlo` run the first 100 draws of the same seed separately (the first n draws of a seed do not depend on the total), filled in five at a time; `data/reference_results.json` holds 12 of them for the reference satellite, matched across engines on the wall id exactly and the power to 10⁻⁶. Next to the verdict, the binding limit's ratio is tracked in every draw (`track`), and one line says how often it exceeds 1 and which knobs its ratio follows. The seed is shown and redrawn on demand; it is not part of the share link. The landing page and the README quote the same summary for the optimiser's picks: the 60-day pick is sized on central values, so it finishes in time in only a small share of draws, and its median lands past the deadline. That is the expected result of sizing on the mode of skewed ranges, not a flaw of the pick; a robust pick (§25) is shown beside it when the published study carries one.

## 25. Robust picks

The optimiser's picks are the cheapest designs that meet a deadline on central values. Every one of them sits on a limit or on its deadline, which is what makes it cheapest, so under the uncertain assumptions (§24) most draws miss: the published picks finish in time in only <!--f:central_success_range-->4–8<!--/f--> % of the draws (announced parts, beyond heritage). A robust pick answers the question a planner asks instead: what is the cheapest design that still makes the deadline in most plausible worlds?

**Method** (`engine/src/orbitalsim/robust.py`, run by `orbitalsim optimise` and on its own by `orbitalsim robust`). Every design of a study, plus margin variants of its central picks, is evaluated under the same <!--f:robust_n-->200<!--/f--> draws (seed 1; common random numbers: a draw is one catalogue shared by all designs, so designs are compared on the same luck). A design succeeds in a draw when the study's verdict holds and training ends within the deadline. Per deadline the file records the central pick's success, the cheapest design (central cost) reaching <!--f:robust_threshold_pct-->80<!--/f--> % (the robust pick), the cheapest reaching 50 % (the middle of the trade-off), and, when nothing reaches 80 %, the best success and the limits that block the failing draws.

**Margin variants.** The front alone rarely holds a robust design, since NSGA-II only keeps designs that are best on central values. Around each central pick, 71 variants combine four levers: cold spare GPUs (+0, 10, 25 or 45 %), smaller satellites or cells (×1, 0.8 or 0.65 of the GPUs, so shorter wings and more nodes for the same compute), more nodes (×1, 1.25 or 1.5) and four more laser terminals with radiators 8 K cooler. Variants that fail the central verdict are dropped; the ones that become a pick are written after the designs (`robust.variants`, index ≥ number of designs).

**Results** (announced parts, beyond heritage). No design reaches 80 % within <!--f:d60_days-->60<!--/f--> days (best <!--f:d60_robust_best_pct-->27<!--/f--> %) or <!--f:d100_days-->100<!--/f--> days (best <!--f:d100_robust_best_pct-->72<!--/f--> %): the failing draws are blocked by a limit or finish late because MFU or radiation errors come out worse than the mode (`why_none` in the file lists the limits). For <!--f:d180_days-->180<!--/f--> days the robust pick is <!--f:d180_robust_nodes-->9<!--/f--> × <!--f:d180_robust_mw-->5.5<!--/f--> MW for ~$<!--f:d180_robust_cost_b-->13<!--/f--> B (<!--f:d180_robust_success_pct-->83<!--/f--> %), about twice the central pick's cost; for a year, <!--f:d365_robust_nodes-->6<!--/f--> × <!--f:d365_robust_mw-->5.5<!--/f--> MW for ~$<!--f:d365_robust_cost_b-->8<!--/f--> B (<!--f:d365_robust_success_pct-->84<!--/f--> %). Within heritage, robust picks exist for 180 days and a year only. With flown parts alone, none exists within a year.

**Agreement.** `web/src/components/robust.test.ts` re-runs the TypeScript Monte-Carlo with the same seed on every central, robust and middle entry of the file and matches the Python success frequencies to 10⁻⁶.

**Limits.** The threshold (80 %) and the levers are choices; the success is a frequency under the documented ranges, not a probability that the project succeeds (§24). The search is local: variants of the central picks only, not a new NSGA-II on a robust objective, so a cheaper robust design may exist elsewhere.

## 26. First bending mode of an assembled satellite

Until December 2026 the scenario engine capped an assembled satellite at an 800 m span, an order-of-magnitude estimate. The cap is now derived from the station truss (`web/src/engine/station.ts`, `engine/src/orbitalsim/station.py`, same numbers to 10⁻⁶).

**Model.** The docked cells hang on parallel trusses of the catalogue's station truss (`limits.station.truss`, the 3 m CFRP truss: EI 543 MN·m², 8.0 kg/m), each cantilevered from the middle of the span (the core holds attitude there). The structure share of the node mass (`structure_overhead`, 12 %) pays for the trusses, so each metre of truss carries 1/0.12 times its own mass in cells, whatever the size: the line mass is μ = m_truss (1 + 1/overhead) ≈ 75 kg/m. Rayleigh's quotient with the shape 1 − cos(πx/2a), the one the assembly builder uses, gives

f₁ = (1/2π) √(EI·j (π/span)⁴ / (2 μ (3/2 − 4/π)))

with j the joint factor. The largest span is where f₁ meets the truss floor `min_truss_mode_hz` (10 mHz, the floor the builder already applies). The limit `station_span` keeps its id, compares the span (√area of the docked sheet) with that value, and is now a physical limit (kind `physics`, was `design`).

| Quantity | Value | Status |
| --- | --- | --- |
| Truss EI, mass per metre | 543 MN·m², 8.0 kg/m | estimated (longeron size and modulus) |
| Joint factor j | 0.8 | estimated: latched or bolted joints of an erectable truss are softer than a continuous tube |
| Structure share | 12 % | estimated |
| Floor | 10 mHz | estimated (design threshold of the attitude loop) |
| Largest span | ~<!--f:max_span_m-->750<!--/f--> m (792 m with rigid joints) | derived |

**Effect.** The span wall of the 100 MW station moves from 72 MW (800 m) to ~<!--f:span_mw-->63<!--/f--> MW. Since μ does not depend on the size, f₁ falls as 1/span²: halving the span quadruples the mode. Doubling the joint stiffness loss (j = 0.6) would bring the largest span to ~700 m.

**Domain and limits.** Uniform loading (cells evenly spread, as the engine's sheet assumes); the builder computes the real layout with point masses and is the reference for a given design. The structure share is not raised to stiffen a big station (more trusses for the same cells): that lever exists in the builder only. Torsion and the coupling with wing modes are not modelled.

## 27. Radiator environment and panel efficiency

Until catalogue 2.2 each radiator face absorbed a fixed 250 W/m² (150 for a single-sided panel), the flux of a face looking straight at the Earth. The radiators fly edge-on to the Sun with their plane containing the nadir, so each face sees the Earth at a grazing angle. The absorbed flux is now computed (`web/src/engine/thermal.ts`, `engine/src/orbitalsim/thermal.py`, same numbers to 10⁻⁶), orbit-averaged:

q_abs = ε F q_IR + α F a S k + α S f_sun + q_structure

| Term | Value | Status |
| --- | --- | --- |
| F, view factor of a vertical plate to the Earth | (1/π)[atan(1/√(H²−1)) − √(H²−1)/H²], H = (R + h)/R: 0.28 at 420 km, 0.23 at 700 km | geometry |
| q_IR, Earth infrared | 239 W/m² | measured (CERES EBAF global mean) |
| a, albedo | 0.29 | measured (CERES EBAF) |
| k, orbit average of the Sun's zenith cosine below the satellite | 0.32 inclined (≈ 1/π), 0.1 dawn-dusk | estimated |
| f_sun, share of sunlight the attitude lets reach the faces | 0.25 inclined, 0.1 dawn-dusk | estimated (unchanged) |
| α, solar absorptivity of the coating | 0.08 new, 0.20 aged | estimated (unchanged) |
| q_structure, infrared from the satellite's own wings and structure | 30 W/m² (60 single-sided) | estimated |

At 500 km on an inclined orbit a face absorbs ~117 W/m² new and ~162 W/m² aged (was 250 and 291).

**Panel efficiency.** A real panel radiates less than a plate at the loop temperature: fins, the drop from the fluid to the surface, the gradient along the panel. The emitted flux is ε η σ T⁴ with η = 0.76 (`thermal_loop.radiator_panel_efficiency`), fitted so the engine rejects what the ISS radiators are rated for (70 kW on six two-sided 79 m² panels, loop near 280 K, 424 km, aged coating). The usual range is 0.75-0.9. The ISS case of the validation bench is now calibrated, not a test. The SpaceX AI1 announcement (110 m² for ~140 kW) stays an independent check: the engine needs about half again as much.

**Effect.** The two changes nearly cancel at 350 K: the reference satellite needs 116 m² of radiator (was 105 m²), and its mass per kW is unchanged (42 kg/kW).

**Limits.** Orbit averages: the panel is sized on the mean, not on the hot part of the orbit (the loop's heat capacity is not used to justify it). No shadowing between wings and radiators, no attitude error; the knob `absorbed_flux` (0.7-1.6) covers both.

## 28. Radiation errors per accelerator

Every accelerator uses the error rates measured on Google's TPU v6e under protons (dose per silent error, uncorrectable HBM error, chip crash, host error). They stay the central values: per-device upset rates of memory have stayed roughly flat over generations as cells shrink, so scaling them with capacity alone would overstate the newer chips; no public data says by how much. What changes is the spread. The Monte-Carlo knob `radiation_errors` (0.33-3) is raised, for each chip, to its own weight `see.spread`: 0.35 for the tested TPU v6e (~0.7-1.5, the scatter of beam tests), 0.8 for TPU v7 (same family), 1 for the chips extrapolated from the TPU (Rubin, B300, MI455X, Trainium3, H100). The weight is a general mechanism of the knobs (`weight` in a target, both engines).

## 29. MFU at scale

The models' MFU is read at the size of the NVIDIA fleet study's 6,144-GPU MoE run. It now falls a few % per doubling of the synchronous group (the GPUs that must step together: the whole fleet in data-parallel training, one node with DiLoCo):

MFU × (1 − 0.03 log₂(N / 6,144)), within 0.6-1.1

Llama 3 405B ran at 43 % MFU on 8,192 H100 and 41 % on 16,384 (arXiv 2407.21783); MegaScale reached 55.2 % on 12,288 GPUs, a few % under its smaller runs (arXiv 2402.15627). A 21 MW assembled satellite (~7,600 GPUs) training with DiLoCo keeps 0.99 of the MFU, a 59 MW one (~21,000 GPUs) 0.95, a data-parallel fleet of 38,000 GPUs 0.92. The factor is shown in the training explanation of the Orbit tab.

**Effect on the front.** It slightly penalises the biggest single satellites. Together with §26 and §27 the published picks changed (ASSUMPTIONS-CHANGELOG.md), but the front is flat: the catalogue-2.1 picks now cost 0-3 % more and take 0-6 % longer than the new ones.

**Limits.** One slope for all hardware and models; memory per GPU and the mix of tensor, pipeline and expert parallelism are not modelled separately.

## 30. Limits as ranges, and the Rankings tab

The Rankings tab (route `/optimiser`, `web/src/optimiser/ranges.ts` and `results.ts`, run in a web worker) no longer tries a fixed grid of sizes. It works in two stages.

**1. Each limit becomes a range.** For one combination of parts (accelerator, solar array, radiator, launcher) every limit of a single satellite is read as a function of its size (number of GPUs). The size is scanned on 31 log-spaced points from 1 to 40,000 GPUs, then each edge is found by bisection to one GPU. A limit gives a floor (it fails below a size, e.g. the total dose of a small, thinly shielded satellite), a cap (it fails above, e.g. wing stiffness, launch mass) or never passes. The intersection of the ranges is the band of sizes that pass the shared verdict (section 21). An empty band names the limit that never passes, or the floor that crosses a cap. The Rankings tab draws these ranges on a log kW axis for the selected satellite.

**2. Each range is tested.** Inside the band, the settings that make the kWh cheapest are found by coordinate descent: radiator temperature (300-360 K), altitude (450-1,000 km), spare GPUs (0-20 %) and shielding (0-4 mm); the satellite carries the most wings allowed (8). Then the size inside the band with the cheapest kWh is kept. The cost per kWh is the total cost per useful MW over 20 years divided by the energy it delivers; the ground reference is the catalogue's ground data center cost (`economics.ground_usd_per_mw_20y`, 1.51 USD/kWh).

**3. Fleets.** The best satellites are flown as a constellation (DiLoCo, synchronous, or the model split in compressed pipeline stages), a tight formation (synchronous, or split in pipeline stages with two short-range terminals; short-range optics are ground-only, so formations appear in the prospective readiness mode), one assembled satellite or 2-32 assembled satellites with DiLoCo, with 4 or 16 long-range laser terminals. Each fleet is sized to the largest that fits the budget (hardware, launches and five years of operations) and passes the verdict. The tab shows the fastest run, the cheapest run that ends within 180 days (cost of a run = total cost × run length / fleet life) and the largest model of the chosen family (parameters and tokens both scaled by √s, Chinchilla-style) that trains within 90 days. Results within 5 % go to the cheaper.

**Money.** The engines count in USD. The French page shows euros at the ECB reference rate of 18 Dec. 2026, 1 EUR = 1.0704 USD (`web/src/app/currency.ts`).

**Limits.** The ranges are found for one satellite at a time; fleet-level limits (launch cadence, laser bandwidth, model fit) are checked after sizing, not turned into ranges. Settings are tuned by coordinate descent, which can miss a joint optimum; the published NSGA-II front (section 10) remains the reference for whole architectures.

## 31. SparseLoCo and the model split in compressed pipeline stages

Two training strategies added on 20 Dec. 2026 (`networking.sparseloco_bits_per_param`, `networking.pipeline`; `pipelinePlan` in `scenario.ts`, `pipeline_plan` in `scenario.py`). Both are marked by maturity in the catalogue's provenance: SparseLoCo *measured* (lab up to 2B, a 72B run over the internet), the compressed pipeline *extrapolated* (measured up to 1B only).

**SparseLoCo** (strategy `sparseloco`; arXiv 2508.15706, Covenant-72B arXiv 2603.08163). DiLoCo with a sparse message: each replica keeps the top 3 % of its outer gradient (chunks of 4,096 values), quantises them to 2 bits, codes their positions (Rice coding) and carries the rest over to the next sync (error feedback). The paper's 512M model sends 17.21 MB per sync: **0.27 bit per parameter**, 15× less than FP4 DiLoCo, at the same loss as DiLoCo up to 2B. Sparse messages do not add up along a ring, so each node receives the message of every other replica (the paper's naive all-gather): *needed = (M−1) × P × 0.27 / (10 t)*. It beats DiLoCo's ring (*2(M−1)/M × 4 bits*) up to ~30 replicas and loses beyond. Same quality factor as DiLoCo (0.95 and the replica penalty).

**Model split in compressed pipeline stages** (strategy `pipeline`; Heterogeneous SparseLoCo, arXiv 2601.02360). When one node cannot hold the model, *k = ⌈GPUs to hold a copy / GPUs per node⌉* nodes each hold a slice of the layers; expert and tensor traffic stays inside each node. Per step a node sends the activations of every token forward and receives their gradients backward: *2 × B × d × 16 bits*, with the hidden width estimated from the active parameters, *d = (N_active / 0.094)^(1/3)* (12 L d² per layer with L ≈ d / 128; DeepSeek-V3: 7,330 vs 7,168). The transfer must fit in half of the step. If the lasers cannot carry it, the activations are projected onto 1/8 of their width: the paper loses 3-4 % in loss at 512M and recovers most of it with 20 % more tokens, so the efficiency is ×0.83. Whole pipelines (*G = ⌊N / k⌋*, the rest of the fleet idles) sync their slice with SparseLoCo, and pay DiLoCo's quality factor for *G* replicas. The pipeline bubble costs *(k−1) / (m + k − 1)* with *m = max(32, 4k)* microbatches. The failure domain is one pipeline.

Example (GPT-6 class, 8T, `constellation_sync` preset with this strategy): 7 satellites of ~150 kW per pipeline, 28 pipelines, compressed activations need ~0.15 Tbit/s per satellite against 0.31 Tbit/s of lasers: ~330 days instead of being out of reach (28 Tbit/s needed with the split of section 8).

**Limits.** The compression was measured on models of 178M to 1B parameters; nothing says it holds at 8T. The hidden width is an estimate from parameter counts, and the 16-bit activations, 50 % overlap window and microbatch count are estimates too. A formation of hundreds of satellites within a few km (what the Rankings tab finds with short-range optics) is far beyond the 81 satellites Suncatcher studied.
