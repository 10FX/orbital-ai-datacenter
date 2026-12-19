"""Robust picks of the published front: how each design holds up under the uncertain assumptions (MODEL.md §25).

Every design of a study is evaluated under the same Monte-Carlo draws (``montecarlo.py``, common random
numbers: one draw = one catalogue, shared by all designs), so two designs are compared on the same
luck. Per deadline, the robust pick is the cheapest design (central cost) that finishes in time in at
least ``THRESHOLD`` of the draws, feasible under the study's verdict; the 50 % pick shows the middle
of the trade-off. The success frequency holds under the documented ranges only: it is not a
probability that the real project succeeds.
"""

from __future__ import annotations

import copy
import math
from typing import Any

from .assumptions import apply_assumptions
from .catalog import Catalog
from .montecarlo import draw_knobs, quantile
from .rules import verdict
from .scenario import evaluate_scenario

N = 200
SEED = 1
# 80 %: a run planned on a design that misses its deadline in more than one draw in five is not a plan;
# much higher would chase the tails of ranges that are themselves estimates (MODEL.md §24).
THRESHOLD = 0.8
MIDDLE = 0.5


def merge(base: Any, patch: Any) -> Any:
    """Base scenario + a design's patch (same rule as mergeDeep in web/src/components/pareto.ts)."""
    if isinstance(base, dict) and isinstance(patch, dict):
        out = copy.deepcopy(base)
        for k, v in patch.items():
            out[k] = merge(base.get(k), v) if isinstance(v, dict) and isinstance(base.get(k), dict) else copy.deepcopy(v)
        return out
    return copy.deepcopy(patch)


def design_scenario(base: dict, design: dict) -> dict:
    return merge(base, design["patch"])


def _r(x: float | None, digits: int = 4) -> float | None:
    if x is None or not math.isfinite(x):
        return None
    return float(f"{x:.{digits}g}")


def deadlines(study: dict) -> list[int]:
    """The deadline of each 'Train in ≤ N days' highlight of the study."""
    out = []
    for h in study["highlights"]:
        label = h["label"]
        if label.startswith("Train in ≤ "):
            out.append(int(label.split("≤ ")[1].split(" ")[0]))
    return out


def outcomes(scenarios: list[dict], cat: Catalog, mode: str, n: int = N, seed: int = SEED) -> list[list[tuple]]:
    """Per design, per draw: (feasible under ``mode``, training days, total cost USD, blocking ids); inf when not finite."""
    work = copy.deepcopy(cat)
    bases: dict = {}
    res: list[list[tuple]] = [[] for _ in scenarios]
    for kn in draw_knobs(cat, n, seed):
        apply_assumptions(work, kn, bases)
        for i, sc in enumerate(scenarios):
            r = evaluate_scenario(sc, work)
            days = r["workload"]["train_days"]
            cost = r["cost_usd"]["total"]
            days = days if isinstance(days, (int, float)) and days is not None and math.isfinite(days) else math.inf
            cost = cost if isinstance(cost, (int, float)) and math.isfinite(cost) else math.inf
            v = verdict(r, mode)
            res[i].append((v["feasible"], days, cost, tuple(v["blocking"])))
    return res


# Margin variants around each central pick: the front's designs all sit on a limit (that is what makes
# them cheapest), so under the draws most fail. Levers, combined: cold spare GPUs, smaller cells or
# satellites (shorter wings, same compute), more nodes (time margin), more laser terminals with cooler
# radiators. Only the variants that become a pick are kept in the JSON.
SPARES = (0.0, 0.1, 0.25, 0.45)
SHRINK = (1.0, 0.8, 0.65)
MORE_NODES = (1.0, 1.25, 1.5)
LINKS = (False, True)


def variants(sc: dict) -> list[dict]:
    out = []
    station = sc["node"]["type"] == "station"
    for sp in SPARES:
        for k in SHRINK:
            for m in MORE_NODES:
                for links in LINKS:
                    if sp == 0 and k == 1 and m == 1 and not links:
                        continue
                    v = copy.deepcopy(sc)
                    s = v["satellite"]
                    s["spare_gpu_fraction"] = round(min(0.6, s.get("spare_gpu_fraction", 0) + sp), 3)
                    gpus = max(8, round(s["gpu_count"] * k))
                    scale = s["gpu_count"] / gpus
                    s["gpu_count"] = gpus
                    s["thruster_count"] = max(2, math.ceil(gpus / 200))
                    f = v["fleet"]
                    nodes = f["planes"] * f["per_plane"]
                    if station:
                        v["node"]["cells"] = max(2, round(v["node"]["cells"] * scale))
                        nodes = max(1, round(nodes * m))
                    else:
                        nodes = max(1, round(nodes * scale * m))
                    f["per_plane"] = math.ceil(nodes / f["planes"])
                    if links:
                        s["isl_count"] = min(16, s["isl_count"] + 4)
                        s["radiator_temp_k"] = round(s["radiator_temp_k"] - 8, 1)
                    out.append(v)
    return out


def _record(sc: dict, base: dict, cat: Catalog, mode: str, variant_of: int) -> dict | None:
    from .constellation import _round, assess, scenario_patch, summarise

    a = assess(sc, cat, mode == "heritage")
    if not a["feasible"]:
        return None
    d = summarise(sc, a)
    d.pop("scenario")
    d["patch"] = scenario_patch(sc, base)
    d["on_2d_front"] = False
    d["variant_of"] = variant_of
    return _round(d)


def robust_study(study: dict, base: dict, cat: Catalog, mode: str, n: int = N, seed: int = SEED) -> dict:
    front = study["designs"]
    targets = deadlines(study)
    centrals = sorted({h["index"] for h in study["highlights"] if h["label"].startswith("Train in ≤ ")})
    extra: list[dict] = []
    extra_sc: list[dict] = []
    for i in centrals:
        for v in variants(design_scenario(base, front[i])):
            rec = _record(v, base, cat, mode, i)
            if rec is not None:
                extra.append(rec)
                extra_sc.append(v)
    designs = front + extra
    out = outcomes([design_scenario(base, d) for d in front] + extra_sc, cat, mode, n, seed)
    success: list[list[float]] = []
    days_q: list[list[float | None]] = []
    cost_q: list[list[float | None]] = []
    for draws in out:
        success.append([sum(1 for f, dd, _, _ in draws if f and dd <= t) / n for t in targets])
        ds = sorted(x[1] for x in draws)
        cs = sorted(x[2] for x in draws)
        days_q.append([_r(quantile(ds, 0.5)), _r(quantile(ds, 0.9))])
        cost_q.append([_r(None if (q := quantile(cs, p)) is None else q / 1e9) for p in (0.5, 0.9)])

    def pick(j: int, level: float) -> dict | None:
        ok = [i for i in range(len(designs)) if success[i][j] >= level]
        if not ok:
            return None
        i = min(ok, key=lambda k: (designs[k]["cost_busd"], k))
        return {
            "index": i,
            "success": success[i][j],
            "p50_days": days_q[i][0],
            "p90_days": days_q[i][1],
            "p50_cost_busd": cost_q[i][0],
            "p90_cost_busd": cost_q[i][1],
        }

    def why(j: int, t: int) -> dict:
        """When no design reaches the threshold: the best one, and what fails it in its draws."""
        i = max(range(len(designs)), key=lambda k: (success[k][j], -designs[k]["cost_busd"]))
        count: dict[str, int] = {}
        late = 0
        for f, dd, _, blocking in out[i]:
            for b in blocking:
                count[b] = count.get(b, 0) + 1
            late += f and dd > t
        top = sorted(count.items(), key=lambda x: (-x[1], x[0]))[:3]
        return {"best_success": success[i][j], "late": late / n, "blocked_by": [{"id": b, "share": c / n} for b, c in top]}

    picks = []
    for j, t in enumerate(targets):
        central = next(h["index"] for h in study["highlights"] if h["label"] == f"Train in ≤ {t} days")
        picks.append(
            {
                "days": t,
                "central": {
                    "index": central,
                    "success": success[central][j],
                    "p50_days": days_q[central][0],
                    "p90_days": days_q[central][1],
                },
                "robust": pick(j, THRESHOLD),
                "middle": pick(j, MIDDLE),
            }
        )
        if picks[-1]["robust"] is None:
            picks[-1]["why_none"] = why(j, t)
    # Keep the front's arrays whole and only the variants that became a pick.
    used = sorted({x["index"] for p in picks for x in (p["robust"], p["middle"]) if x and x["index"] >= len(front)})
    remap = {old: len(front) + j for j, old in enumerate(used)}
    for p in picks:
        for key in ("robust", "middle"):
            if p[key] and p[key]["index"] in remap:
                p[key]["index"] = remap[p[key]["index"]]
    keep = list(range(len(front))) + used
    return {
        "threshold": THRESHOLD,
        "middle": MIDDLE,
        "n": n,
        "seed": seed,
        "deadlines": targets,
        "picks": picks,
        "evaluated_variants": len(extra),
        # Margin variants kept (picks only); index i >= len(designs) means variants[i - len(designs)].
        "variants": [designs[i] for i in used],
        # Per design, then per kept variant: success per deadline, [P50, P90] days, [P50, P90] cost (B USD).
        "success": [[round(x, 3) for x in success[i]] for i in keep],
        "days": [days_q[i] for i in keep],
        "cost_busd": [cost_q[i] for i in keep],
    }


def add_robust(front: dict, cat: Catalog, presets: list[dict], n: int = N, seed: int = SEED) -> dict:
    """Adds a `robust` block to every study of a published front (in place) and returns it."""
    base = next(p for p in presets if p["id"] == front["base_preset"])
    for r in front["readiness"].values():
        for mode, study in r["modes"].items():
            study["robust"] = robust_study(study, base, cat, mode, n, seed)
    return front
