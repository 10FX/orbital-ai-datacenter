"""Multi-objective constellation optimiser (pymoo NSGA-II).

Searches whole architectures, from one big satellite to a swarm of small ones or a few
assembled stations, for one workload (default: train the 10T-parameter MoE).

Objectives (all minimised):
  1. total cost (hardware + launch + operations over the lifetime), B USD
  2. training time of the workload, days
  3. physical margin: worst ratio among the scaling walls (1.0 = on the wall)

Compute (PFLOPS, MW) is not a separate objective: for a given architecture it is the
inverse of the training time, so it is reported on every design instead.

Constraints: the shared verdict of ``rules.py`` (the same as the grid and the browser's
NSGA-II): every limit that blocks in the verdict mode must be within 1 and the training
run must be able to happen (model fits, finishes within the fleet's life). ``strict`` is the
"heritage" verdict mode: flight-experience markers (ISS mass, ISS array area) and the debris
risk markers block too.

Parts: only those the readiness mode allows (``rules.search_parts``): "flown" (every part
works in orbit today), "announced" (adds qualified and announced flight hardware, the
default) or "prospective" (adds ground products and design targets).

Needs the ``optim`` extra: ``uv sync --extra optim``.
"""

from __future__ import annotations

import copy
import math
from dataclasses import dataclass, field
from typing import Any

from .catalog import Catalog, load_catalog
from .rules import blocks_in, resolve_mode, search_parts, verdict, verdict_mode
from .scenario import evaluate_scenario

# Fewest wings the search tries; the most comes from rule ``solar_wing_count`` (limits.max_solar_wings).
MIN_WINGS = 2


@dataclass(frozen=True)
class Var:
    name: str
    kind: str  # "choice" | "int" | "real"
    options: tuple = ()
    lo: float = 0.0
    hi: float = 1.0
    log: bool = False

    def decode(self, u: float) -> Any:
        u = min(1.0, max(0.0, float(u)))
        if self.kind == "choice":
            return self.options[min(len(self.options) - 1, int(u * len(self.options)))]
        if self.log:
            x = math.exp(math.log(self.lo) + u * (math.log(self.hi) - math.log(self.lo)))
        else:
            x = self.lo + u * (self.hi - self.lo)
        return int(round(x)) if self.kind == "int" else x


def design_space(tech: str = "announced", cat: Catalog | None = None) -> list[Var]:
    """Search variables for a readiness mode (old names: current = announced, near_term = prospective)."""
    cat = cat if cat is not None else load_catalog()
    t = search_parts(cat, tech)
    max_wings = cat["limits"].get("max_solar_wings", 8)
    return [
        Var("node_type", "choice", ("satellite", "station")),
        Var("gpu", "choice", tuple(t["gpus"])),
        Var("gpu_count", "int", lo=8, hi=2000, log=True),  # per satellite, or per station cell
        Var("cells", "int", lo=2, hi=3000, log=True),  # station only
        Var("solar", "choice", tuple(t["solar"])),
        Var("solar_wings", "int", lo=MIN_WINGS, hi=max_wings),
        Var("radiator", "choice", tuple(t["radiators"])),
        Var("radiator_temp_k", "real", lo=300, hi=365),  # the junction limit (radiator + 15 K <= 105 C) binds at 363 K
        Var("isl", "choice", tuple(t["isl"])),
        Var("isl_count", "int", lo=1, hi=16),
        Var("launcher", "choice", tuple(t["launchers"])),
        Var("altitude_km", "real", lo=400, hi=1500),  # radiation tables cover 400-2000 km: drag closes the bottom, the inner belt the top
        Var("shielding_kg_per_gpu", "real", lo=0, hi=12),  # aluminium around the racks: ~7 mm per kg; tables stop at 100 mm
        Var("orbit", "choice", ("sso_dawn_dusk", "inclined")),
        Var("nodes", "int", lo=1, hi=1000, log=True),
        Var("layout", "choice", ("walker", "cluster")),
        Var("planes_exp", "real", lo=0, hi=1),  # planes = nodes ** planes_exp
        Var("cluster_spacing_km", "real", lo=0.1, hi=500, log=True),
        Var("strategy", "choice", ("diloco", "sync", "sparseloco", "pipeline")),
        Var("spare_gpu_fraction", "real", lo=0, hi=0.6),  # cold spare GPUs on board (GPUs die at ~4-10 %/yr)
        Var("maintenance", "choice", ("none", "robotic")),  # robots swap dead GPUs at each resupply
        Var("pmad", "choice", tuple(t["pmad"])),  # power conditioning: the flown 100 V bus or the high-voltage one
        Var("thruster", "choice", tuple(t["thrusters"])),
    ]


def encode(sc: dict, space: list[Var]) -> list[float]:
    """Inverse of ``decode`` (approximately): used to warm-start the search from known designs."""
    s, f = sc["satellite"], sc["fleet"]
    nodes = max(1, f["planes"] * f["per_plane"])
    values = {
        **{k: s[k] for k in ("gpu", "gpu_count", "solar", "solar_wings", "radiator", "radiator_temp_k", "isl", "isl_count")},
        **{k: s[k] for k in ("launcher", "altitude_km", "orbit", "shielding_kg_per_gpu")},
        "node_type": sc["node"]["type"],
        "cells": sc["node"]["cells"],
        "nodes": nodes,
        "layout": f["layout"],
        "planes_exp": math.log(f["planes"]) / math.log(nodes) if nodes > 1 else 0.0,
        "cluster_spacing_km": f["cluster_spacing_km"],
        "strategy": sc["strategy"],
        "spare_gpu_fraction": s.get("spare_gpu_fraction") or 0.0,
        "maintenance": s.get("maintenance") or "none",
        "pmad": s.get("pmad"),
        "thruster": s.get("thruster"),
    }
    u = []
    for var in space:
        v = values[var.name]
        if var.kind == "choice":
            # Left on auto (None): the first option, the catalogue's default; unknown: the middle.
            i = var.options.index(v) if v in var.options else 0 if v is None else None
            u.append((i + 0.5) / len(var.options) if i is not None else 0.5)
        elif var.log:
            u.append((math.log(max(var.lo, min(var.hi, v))) - math.log(var.lo)) / (math.log(var.hi) - math.log(var.lo)))
        else:
            u.append((max(var.lo, min(var.hi, v)) - var.lo) / (var.hi - var.lo))
    return u


def archetype_seeds(base: dict) -> list[dict]:
    """Hand-made starting points, one per architecture family, so no family is missed by chance."""
    out = []
    for node_type, gpus, cells, wings, nodes, layout, strategy in (
        ("satellite", 83, 1, 2, 200, "walker", "sync"),  # many small satellites
        ("satellite", 600, 1, 8, 36, "cluster", "diloco"),  # ~1 MW satellites each holding a replica
        ("satellite", 1200, 1, 8, 1, "cluster", "diloco"),  # one very big satellite
        ("station", 55, 60, 2, 6, "cluster", "diloco"),  # research hybrid
        ("station", 55, 400, 4, 1, "cluster", "diloco"),  # one big station
        ("station", 55, 30, 2, 40, "walker", "sync"),  # many stations, synchronous
        ("station", 106, 16, 8, 25, "cluster", "diloco"),  # ~5 MW stations, as many as a 2-month run needs
        ("satellite", 400, 1, 8, 168, "walker", "pipeline"),  # ~0.4 MW satellites, the model split in pipeline stages
    ):
        sc = copy.deepcopy(base)
        # Radiators at 350 K (junction 92 C): hotter chips die ~2x faster every 10 K.
        sc["satellite"].update(gpu_count=gpus, solar_wings=wings, isl="lct_100g", isl_count=4, altitude_km=650, radiator_temp_k=350)
        sc["node"] = {"type": node_type, "cells": cells}
        sc["fleet"] = {"layout": layout, "planes": 1, "per_plane": nodes, "phasing": 0, "cluster_spacing_km": 10.0}
        sc["strategy"] = strategy
        if (node_type, gpus, cells, nodes) == ("station", 106, 16, 25):
            # Last front's 2-month design, cooled to 355 K (it ran at 363 K) with two terminals per cell.
            sc["satellite"].update(radiator="iss_heritage", radiator_temp_k=355, isl_count=2, altitude_km=520, shielding_kg_per_gpu=6.7)
        out.append(sc)
    return out


def decode(u, space: list[Var], base: dict) -> dict:
    """Map a point of [0,1]^n to a full scenario (base supplies every other field)."""
    v = {var.name: var.decode(x) for var, x in zip(space, u, strict=True)}
    sc = copy.deepcopy(base)
    s = sc["satellite"]
    for k in ("gpu", "gpu_count", "solar", "solar_wings", "radiator", "isl", "isl_count", "launcher", "orbit", "pmad", "thruster"):
        s[k] = v[k]
    s.pop("host", None)  # the accelerator's own host
    s["radiator_temp_k"] = round(v["radiator_temp_k"], 1)
    s["altitude_km"] = round(v["altitude_km"])
    s["shielding_kg_per_gpu"] = round(v["shielding_kg_per_gpu"], 2)
    s["spare_gpu_fraction"] = round(v["spare_gpu_fraction"], 3)
    s["maintenance"] = v["maintenance"]
    s["inclination_deg"] = 53.0 if v["orbit"] == "inclined" else s.get("inclination_deg", 98.0)
    s["thruster_count"] = max(2, math.ceil(s["gpu_count"] / 200))  # one Hall thruster per ~360 kW, min 2
    station = v["node_type"] == "station"
    sc["node"] = {"type": v["node_type"], "cells": v["cells"] if station else 1}
    nodes = v["nodes"]
    if v["layout"] == "cluster":
        planes, per_plane = 1, nodes
    else:
        planes = max(1, round(nodes ** v["planes_exp"]))
        per_plane = math.ceil(nodes / planes)
    sc["fleet"] = {
        "layout": v["layout"],
        "planes": planes,
        "per_plane": per_plane,
        "phasing": 1 if planes > 1 else 0,
        "cluster_spacing_km": round(v["cluster_spacing_km"], 2),
    }
    sc["strategy"] = v["strategy"]
    sc["name"] = "Optimised design"
    return sc


def assess(sc: dict, cat: Catalog, strict: bool) -> dict:
    """Objectives, constraint violation and summary of one scenario (the shared verdict of ``rules.py``)."""
    r = evaluate_scenario(sc, cat)
    w = r["workload"]
    mode = verdict_mode(strict)
    v = verdict(r, mode)
    # The margin counts the limits that block in this mode and grow with the design, money and schedule aside.
    physical = [lim for lim in r["limits"] if lim["scales"] and lim["kind"] != "programme" and blocks_in(lim, mode)]
    violation = v["violation"]
    days = w["train_days"] if w["train_days"] else 1e6
    margin = max((lim["ratio"] for lim in physical), default=0.0)
    soft_over = [lim["id"] for lim in r["limits"] if lim["soft"] and lim["ratio"] > 1]
    return {
        "objectives": [r["cost_usd"]["total"] / 1e9, days, min(margin, 1e3)],
        "violation": violation,
        "feasible": v["feasible"],
        "blocking": v["blocking"],
        "result": r,
        "physical": physical,
        "soft_over": soft_over,
    }


def archetype(sc: dict, r: dict) -> str:
    nodes = r["fleet"]["nodes"]
    strategy = sc["strategy"]
    fits = r["workload"]["fits_in_node"]
    sparse = strategy == "sparseloco" or (strategy == "pipeline" and fits)
    if sc["node"]["type"] == "station":
        if nodes == 1:
            return "Single assembled station"
        if strategy == "diloco" and fits:
            return "Assembled stations + DiLoCo"
        if sparse and fits:
            return "Assembled stations + SparseLoCo"
        if strategy == "pipeline":
            return "Assembled stations, model split"
        return "Assembled stations, sync"
    if nodes == 1:
        return "Single satellite"
    if fits and strategy == "diloco":
        return "Big satellites + DiLoCo"
    if fits and sparse:
        return "Big satellites + SparseLoCo"
    if strategy == "pipeline":
        return "Satellite swarm, model split" if sc["fleet"]["layout"] == "cluster" else "Constellation, model split"
    return "Satellite swarm, sync" if sc["fleet"]["layout"] == "cluster" else "Constellation, sync"


def summarise(sc: dict, a: dict) -> dict:
    r = a["result"]
    s, n, f, w = r["sat"], r["node"], r["fleet"], r["workload"]
    lifetime_days = sc["satellite"]["lifetime_years"] * 365.25
    physical = a["physical"]
    worst = max(physical, key=lambda lim: lim["ratio"]) if physical else None
    return {
        "archetype": archetype(sc, r),
        "cost_busd": r["cost_usd"]["total"] / 1e9,
        "train_days": w["train_days"],
        "margin": worst["ratio"] if worst else 0.0,
        "closest_limit": worst["id"] if worst else None,
        "soft_over": a["soft_over"],
        "nodes": f["nodes"],
        "node_type": n["type"],
        "node_mw": n["power_kw"] / 1000,
        "node_mass_t": n["mass_kg"] / 1000,
        "node_span_m": n["span_m"],
        "fleet_mw": f["power_mw"],
        "gpus": f["gpus"],
        "pflops_fp8": f["pflops_fp8"],
        "efficiency": w["efficiency"],
        "launches": f["launches"],
        "launch_years": f["launch_years"],
        "kg_per_kw": s["kpi"]["kg_per_kw"],
        "altitude_km": sc["satellite"]["altitude_km"],
        "shield_mm": s["radiation"]["shield_mm"],
        "dose_rad_per_yr": s["radiation"]["dose_rad_per_yr"],
        "radiation_goodput": r["radiation"]["goodput"],
        "interrupts_per_day": r["radiation"]["interrupts_per_day"],
        "usd_per_mw_20y": r["cost_usd"]["per_mw_20y"],
        # Share of the fleet's lifetime cost spent on one training run.
        "run_cost_busd": r["cost_usd"]["total"] / 1e9 * w["train_days"] / lifetime_days if w["train_days"] else None,
        "scenario": sc,
    }


@dataclass
class OptimResult:
    strict: bool
    tech: str
    front: list[dict]
    refined: list[dict] = field(default_factory=list)
    history: list[dict] = field(default_factory=list)
    evaluations: int = 0


def _nondominated(points: list[list[float]]) -> list[int]:
    keep = []
    for i, p in enumerate(points):
        dominated = False
        for j, q in enumerate(points):
            if j != i and all(a <= b for a, b in zip(q, p, strict=True)) and any(a < b for a, b in zip(q, p, strict=True)):
                dominated = True
                break
        if not dominated:
            keep.append(i)
    return keep


def optimise(
    base: dict,
    cat: Catalog,
    strict: bool = True,
    pop_size: int = 200,
    generations: int = 300,
    seeds: tuple[int, ...] = (1, 2, 3),
    tech: str = "announced",
    refine_targets: tuple[float, ...] = (),
    refine_generations: int = 150,
    refine_pop: int = 100,
    verbose: bool = False,
) -> OptimResult:
    """Run NSGA-II from several seeds and merge the feasible non-dominated designs.

    ``refine_targets``: training times (days) for which the cheapest design is then polished by a
    single-objective GA (epsilon-constraint: min cost s.t. days <= target), seeded from the front.
    """
    import numpy as np
    from pymoo.algorithms.moo.nsga2 import NSGA2
    from pymoo.algorithms.soo.nonconvex.ga import GA
    from pymoo.core.problem import ElementwiseProblem
    from pymoo.indicators.hv import HV
    from pymoo.operators.crossover.sbx import SBX
    from pymoo.operators.mutation.pm import PM
    from pymoo.optimize import minimize

    tech = resolve_mode(tech)
    space = design_space(tech, cat)

    class Problem(ElementwiseProblem):
        def __init__(self):
            super().__init__(n_var=len(space), n_obj=3, n_ieq_constr=1, xl=0.0, xu=1.0)

        def _evaluate(self, x, out, *args, **kwargs):
            a = assess(decode(x, space, base), cat, strict)
            out["F"] = [a["objectives"][0], math.log10(a["objectives"][1]), a["objectives"][2]]
            out["G"] = [a["violation"]]

    # Hypervolume in (log10 cost, log10 days, margin) against a fixed reference point.
    ref = np.array([3.0, 4.0, 1.5 if not strict else 1.0])
    hv = HV(ref_point=ref)
    history: list[dict] = []
    pool: list[np.ndarray] = []
    evals = 0
    for seed in seeds:

        def callback(algo, seed=seed):
            opt = algo.opt
            feas = opt[opt.get("CV")[:, 0] <= 0] if len(opt) else opt
            if len(feas) == 0:
                value = 0.0
            else:
                F = feas.get("F").copy()
                F[:, 0] = np.log10(np.maximum(F[:, 0], 1e-3))
                value = float(hv(F))
            history.append({"seed": seed, "generation": algo.n_gen, "evaluations": algo.evaluator.n_eval, "hypervolume": value})

        rng = np.random.default_rng(seed)
        seeds_x = np.array([encode(sc, space) for sc in archetype_seeds(base)])
        jitter = np.clip(np.repeat(seeds_x, 3, axis=0) + rng.normal(0, 0.03, (len(seeds_x) * 3, len(space))), 0, 1)
        X0 = np.vstack([seeds_x, jitter, rng.random((pop_size - 4 * len(seeds_x), len(space)))])
        algo = NSGA2(pop_size=pop_size, sampling=X0, crossover=SBX(prob=0.9, eta=15), mutation=PM(eta=20), eliminate_duplicates=True)
        res = minimize(Problem(), algo, ("n_gen", generations), seed=seed, callback=callback, verbose=False)
        evals += res.algorithm.evaluator.n_eval
        if res.X is not None:
            X = np.atleast_2d(res.X)
            pool.extend(X)
        if verbose:
            print(f"seed {seed}: {len(np.atleast_2d(res.X)) if res.X is not None else 0} designs, HV {history[-1]['hypervolume']:.3f}")

    class Refine(ElementwiseProblem):
        def __init__(self, target: float):
            super().__init__(n_var=len(space), n_obj=1, n_ieq_constr=2, xl=0.0, xu=1.0)
            self.target = target

        def _evaluate(self, x, out, *args, **kwargs):
            a = assess(decode(x, space, base), cat, strict)
            out["F"] = [a["objectives"][0]]
            out["G"] = [a["violation"], math.log10(a["objectives"][1] / self.target)]

    refined: list[dict] = []
    P = np.array(pool) if pool else np.empty((0, len(space)))
    for target in refine_targets:
        days = np.array([assess(decode(x, space, base), cat, strict)["objectives"][1] for x in P]) if len(P) else np.array([])
        near = P[np.argsort(np.abs(np.log(np.maximum(days, 1e-9) / target)))][: refine_pop // 2] if len(P) else P
        for seed in seeds:
            rng = np.random.default_rng(1000 + seed)
            arche = np.array([encode(sc, space) for sc in archetype_seeds(base)])
            X0 = np.vstack([near, arche, rng.random((refine_pop - len(near) - len(arche), len(space)))])
            r = minimize(
                Refine(target), GA(pop_size=refine_pop, sampling=X0, eliminate_duplicates=True), ("n_gen", refine_generations), seed=seed
            )
            evals += r.algorithm.evaluator.n_eval
            if r.X is not None:
                pool.append(np.atleast_2d(r.X)[0])
                refined.append({"target_days": target, "seed": seed, "cost_busd": float(np.atleast_1d(r.F)[0])})
        if verbose:
            costs = [x["cost_busd"] for x in refined if x["target_days"] == target]
            if costs:
                print(f"  refine <= {target:g} days: best {min(costs):.2f} B USD, spread over seeds {max(costs) / min(costs) - 1:.1%}")

    designs = []
    for x in pool:
        sc = decode(x, space, base)
        a = assess(sc, cat, strict)
        if a["violation"] <= 0:
            designs.append(summarise(sc, a))
    pts = [[d["cost_busd"], d["train_days"], d["margin"]] for d in designs]
    front = [designs[i] for i in _nondominated(pts)]
    # Drop near-duplicates (same cost and time within 0.5 %).
    front.sort(key=lambda d: (d["train_days"], d["cost_busd"]))
    unique: list[dict] = []
    for d in front:
        if not any(
            abs(d["cost_busd"] / u["cost_busd"] - 1) < 0.005
            and abs(d["train_days"] / u["train_days"] - 1) < 0.005
            and abs(d["margin"] - u["margin"]) < 0.01
            for u in unique
        ):
            unique.append(d)
    return OptimResult(strict=strict, tech=tech, front=unique, refined=refined, history=history, evaluations=evals)


# ---- Export --------------------------------------------------------------------

# One year was added with the readiness modes: with flown parts only (H100 GPUs) no run under $100 B
# finishes in 180 days, and each study needs at least one pick.
TARGET_DAYS = (30, 60, 100, 180, 365)
# The amortised-run pick stays among runs of at most six months, as before.
RUN_PICK_MAX_DAYS = 180


def _round(x: Any, sig: int = 4) -> Any:
    if isinstance(x, float):
        if not math.isfinite(x) or x == 0:
            return x if math.isfinite(x) else None
        return round(x, sig - 1 - int(math.floor(math.log10(abs(x)))))
    if isinstance(x, dict):
        return {k: _round(v, sig) for k, v in x.items()}
    if isinstance(x, list):
        return [_round(v, sig) for v in x]
    return x


def scenario_patch(sc: dict, base: dict) -> dict:
    """Only what differs from the base scenario (keeps the JSON small)."""
    patch: dict[str, Any] = {}
    for key in ("satellite", "node", "fleet"):
        diff = {k: v for k, v in sc[key].items() if base[key].get(k) != v}
        if diff:
            patch[key] = diff
    if sc["strategy"] != base["strategy"]:
        patch["strategy"] = sc["strategy"]
    return patch


def highlights(front: list[dict]) -> list[dict]:
    """Cheapest design reaching each target training time, plus the cheapest run overall."""
    picks = []
    for target in TARGET_DAYS:
        ok = [d for d in front if d["train_days"] <= target]
        if ok:
            best = min(ok, key=lambda d: d["cost_busd"])
            picks.append({"label": f"Train in ≤ {target} days", "index": front.index(best)})
    runs = [d for d in front if d["run_cost_busd"] is not None and d["train_days"] <= RUN_PICK_MAX_DAYS]
    if runs:
        best = min(runs, key=lambda d: d["run_cost_busd"])
        if front.index(best) not in {p["index"] for p in picks}:
            picks.append({"label": "Cheapest training run (amortised)", "index": front.index(best)})
    return picks


def front_2d(front: list[dict]) -> list[int]:
    """Indices of designs not dominated on (cost, training time) alone."""
    return _nondominated([[d["cost_busd"], d["train_days"]] for d in front])


def export_result(res: OptimResult, base: dict, max_points: int = 160) -> dict:
    front = sorted(res.front, key=lambda d: d["train_days"])
    if len(front) > max_points:  # keep the 2-D front, thin the rest evenly
        core = set(front_2d(front))
        rest = [i for i in range(len(front)) if i not in core]
        step = max(1, math.ceil(len(rest) / max(1, max_points - len(core))))
        keep = sorted(core | set(rest[::step]))
        front = [front[i] for i in keep]
    core = set(front_2d(front))
    designs = []
    for i, d in enumerate(front):
        out = {k: v for k, v in d.items() if k != "scenario"}
        out["patch"] = scenario_patch(d["scenario"], base)
        out["on_2d_front"] = i in core
        designs.append(_round(out))
    # Hypervolume history averaged over seeds, one point every few generations.
    by_gen: dict[int, list[float]] = {}
    for h in res.history:
        by_gen.setdefault(h["generation"], []).append(h["hypervolume"])
    gens = sorted(by_gen)
    stride = max(1, len(gens) // 60)
    history = [{"generation": g, "hypervolume": _round(sum(by_gen[g]) / len(by_gen[g]))} for g in gens[::stride]]
    return {
        "strict": res.strict,
        "tech": res.tech,
        "evaluations": res.evaluations,
        "designs": designs,
        "highlights": highlights(front),
        "refined": [_round(r) for r in res.refined],
        "history": history,
    }
