"""Small design-space exploration: grid search + Pareto front (cost per kW vs. power per satellite).

Pure Python so it runs anywhere; swap in pymoo (NSGA-II) for bigger searches.
"""

from __future__ import annotations

import copy
import itertools
from typing import Any

from .catalog import Catalog
from .scenario import evaluate_scenario

DEFAULT_GRID = {
    "satellite.gpu_count": [20, 40, 55, 83, 110, 150, 200, 300],
    "satellite.solar_wings": [2, 4, 6],
    "satellite.radiator_temp_k": [320, 335, 350],
    "satellite.solar": ["si_rollout", "iii_v_rollout"],
    "satellite.launcher": ["falcon9", "starship_v3"],
}


def _set(d: dict, path: str, value: Any) -> None:
    keys = path.split(".")
    for k in keys[:-1]:
        d = d[k]
    d[keys[-1]] = value


def explore(base: dict, cat: Catalog, grid: dict[str, list] | None = None, allow_soft: bool = True) -> list[dict]:
    """Evaluate every combination; keep feasible ones (no hard limit exceeded)."""
    grid = grid or DEFAULT_GRID
    keys = list(grid)
    rows = []
    for combo in itertools.product(*(grid[k] for k in keys)):
        sc = copy.deepcopy(base)
        for k, v in zip(keys, combo, strict=True):
            _set(sc, k, v)
        res = evaluate_scenario(sc, cat)
        # Hardware only: whether the model to train fits is a fleet question, not a satellite one.
        violated = [
            lim["id"] for lim in res["limits"] if lim["ratio"] > 1 and lim["group"] != "workload" and not (allow_soft and lim["soft"])
        ]
        rows.append(
            {
                **dict(zip(keys, combo, strict=True)),
                "power_kw": res["sat"]["power"]["compute_kw"],
                "usd_per_kw": res["sat"]["kpi"]["usd_per_kw"],
                "kg_per_kw": res["sat"]["kpi"]["kg_per_kw"],
                "first_limit": res["first"]["id"] if res["first"] else None,
                "feasible": not violated,
                "violated": violated,
            }
        )
    return rows


def pareto(rows: list[dict]) -> list[dict]:
    """Feasible designs not dominated on (max power_kw, min usd_per_kw)."""
    feas = [r for r in rows if r["feasible"]]
    front = []
    for r in feas:
        dominated = any(
            o["power_kw"] >= r["power_kw"]
            and o["usd_per_kw"] <= r["usd_per_kw"]
            and (o["power_kw"] > r["power_kw"] or o["usd_per_kw"] < r["usd_per_kw"])
            for o in feas
        )
        if not dominated:
            front.append(r)
    return sorted(front, key=lambda r: r["power_kw"])
