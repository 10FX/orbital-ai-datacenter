"""Monte-Carlo over the uncertain assumptions (``catalog.uncertainty``, MODEL.md §24).

Python twin of ``web/src/engine/montecarlo.ts``: same generator (mulberry32), same normals
(Box-Muller, cosine branch), same normal CDF and inverse log-triangular law, same order of draws,
so one seed gives the same draws and results in both engines.
"""

from __future__ import annotations

import copy
import math
from typing import Any

from .assumptions import apply_assumptions, knobs
from .catalog import Catalog
from .rules import verdict
from .scenario import evaluate_scenario, first_hard_wall, scaling_walls

M32 = 0xFFFFFFFF
OUTPUTS = ("train_days", "cost_usd", "node_kw", "radiation_waste")
PROBS = (0.05, 0.25, 0.5, 0.75, 0.95)


def _imul(a: int, b: int) -> int:
    return (a * b) & M32


class Mulberry32:
    """Deterministic uniform numbers in [0, 1), bit for bit the generator of the TS engine."""

    def __init__(self, seed: int) -> None:
        self.t = seed & M32

    def u32(self) -> int:
        self.t = (self.t + 0x6D2B79F5) & M32
        t = self.t
        r = _imul(t ^ (t >> 15), 1 | t)
        r = r ^ ((r + _imul(r ^ (r >> 7), 61 | r)) & M32)
        return (r ^ (r >> 14)) & M32

    def next(self) -> float:
        return self.u32() / 4294967296


def _normal(rng: Mulberry32) -> float:
    u1 = rng.next()
    u2 = rng.next()
    return math.sqrt(-2 * math.log(1 - u1)) * math.cos(2 * math.pi * u2)


def norm_cdf(z: float) -> float:
    """Normal CDF via erfc (Numerical Recipes erfcc, fractional error < 1.2e-7)."""
    x = -z / math.sqrt(2)
    ax = abs(x)
    t = 1 / (1 + 0.5 * ax)
    e = t * math.exp(
        -ax * ax
        - 1.26551223
        + t
        * (
            1.00002368
            + t
            * (
                0.37409196
                + t
                * (
                    0.09678418
                    + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))
                )
            )
        )
    )
    return 0.5 * (e if x >= 0 else 2 - e)


def log_triangular(u: float, low: float, high: float) -> float:
    """Inverse CDF of the log-triangular law on [low, high] with its mode at 1."""
    a, b = math.log(low), math.log(high)
    if not b > a:
        return 1.0
    fc = -a / (b - a)
    x = a + math.sqrt(u * (b - a) * -a) if u < fc else b - math.sqrt((1 - u) * (b - a) * b)
    return math.exp(x)


def draw_knobs(cat: Catalog, n: int, seed: int) -> list[dict[str, float]]:
    rng = Mulberry32(seed)
    groups = cat["uncertainty"]["groups"]
    out = []
    for _ in range(n):
        g = [_normal(rng) for _ in groups]
        d = {}
        for k in knobs(cat):
            gi = next((i for i, x in enumerate(groups) if k["id"] in x["loadings"]), -1)
            lam = groups[gi]["loadings"][k["id"]] if gi >= 0 else 0.0
            z = lam * (g[gi] if gi >= 0 else 0.0) + math.sqrt(1 - lam * lam) * _normal(rng)
            d[k["id"]] = log_triangular(norm_cdf(z), k["low"], k["high"])
        out.append(d)
    return out


def _fin(x: Any) -> float | None:
    return x if isinstance(x, (int, float)) and x is not None and math.isfinite(x) else None


def quantile(sorted_v: list[float], p: float) -> float | None:
    """Linear-interpolated quantile (numpy's default); infinite values stand for runs that cannot happen."""
    n = len(sorted_v)
    if not n:
        return None
    pos = (n - 1) * p
    lo = math.floor(pos)
    hi = min(n - 1, lo + 1)
    f = pos - lo
    a, b = sorted_v[lo], sorted_v[hi]
    if not math.isfinite(a):
        return None
    if not math.isfinite(b):
        return a if f == 0 else None
    return a + (b - a) * f


def _ranks(v: list[float]) -> list[float]:
    idx = sorted(range(len(v)), key=lambda i: (v[i], i))
    r = [0.0] * len(v)
    i = 0
    while i < len(idx):
        j = i
        while j + 1 < len(idx) and v[idx[j + 1]] == v[idx[i]]:
            j += 1
        for k in range(i, j + 1):
            r[idx[k]] = (i + j) / 2 + 1
        i = j + 1
    return r


def spearman(x: list[float], y: list[float]) -> float:
    rx, ry = _ranks(x), _ranks(y)
    n = len(x)
    mx, my = sum(rx) / n, sum(ry) / n
    sxy = sxx = syy = 0.0
    for i in range(n):
        sxy += (rx[i] - mx) * (ry[i] - my)
        sxx += (rx[i] - mx) ** 2
        syy += (ry[i] - my) ** 2
    return sxy / math.sqrt(sxx * syy) if sxx > 0 and syy > 0 else 0.0


def monte_carlo(
    sc: dict,
    cat: Catalog,
    n: int = 200,
    seed: int = 1,
    mode: str = "beyond_heritage",
    deadline: float | None = None,
    track: list[str] | None = None,
) -> dict:
    """Evaluates a scenario under n draws of the uncertain knobs (the given catalogue is left alone)."""
    work = copy.deepcopy(cat)
    bases: dict = {}
    draws = []
    for kn in draw_knobs(cat, n, seed):
        apply_assumptions(work, kn, bases)
        r = evaluate_scenario(sc, work)
        v = verdict(r, mode)
        out = {
            "train_days": _fin(r["workload"]["train_days"]),
            "cost_usd": _fin(r["cost_usd"]["total"]),
            "node_kw": _fin(r["node"]["power_kw"]),
            "radiation_waste": _fin(r["radiation"]["waste"]),
        }
        d = {"knobs": kn, "out": out, "feasible": v["feasible"], "blocking": v["blocking"]}
        if track:
            # Ratios of the limits asked for (to find which knobs push a given limit).
            d["ratios"] = {i: next((lim["ratio"] for lim in r["limits"] if lim["id"] == i), 0.0) for i in track}
        draws.append(d)
    return {"draws": draws, "summary": summarise(draws, cat, n=n, seed=seed, mode=mode, deadline=deadline)}


def summarise(draws: list[dict], cat: Catalog, n: int, seed: int, mode: str, deadline: float | None) -> dict:
    def val(d: dict, k: str) -> float:
        x = d["out"][k]
        return math.inf if x is None else x

    ok = sum(
        1
        for d in draws
        if d["feasible"] and (deadline is None or (d["out"]["train_days"] is not None and d["out"]["train_days"] <= deadline))
    )
    quantiles, drivers = {}, {}
    for k in OUTPUTS:
        v = [val(d, k) for d in draws]
        s = sorted(v)
        quantiles[k] = [quantile(s, p) for p in PROBS]
        rho = [{"id": kn["id"], "rho": spearman([d["knobs"][kn["id"]] for d in draws], v)} for kn in knobs(cat)]
        drivers[k] = sorted(rho, key=lambda x: (-abs(x["rho"]), x["id"]))
    count: dict[str, int] = {}
    for d in draws:
        for i in d["blocking"]:
            count[i] = count.get(i, 0) + 1
    blocked = sorted(({"id": i, "share": c / len(draws)} for i, c in count.items()), key=lambda x: (-x["share"], x["id"]))
    return {
        "n": n,
        "seed": seed,
        "mode": mode,
        "deadline": deadline,
        "success": ok / len(draws) if draws else 0.0,
        "quantiles": quantiles,
        "drivers": drivers,
        "blockedBy": blocked,
    }


# ---- Maximum power of one satellite under the draws -----------------------------------------
# The first scaling wall costs ~100 evaluations per draw, so it runs on its own, usually on fewer draws:
# the first n draws of a seed are the same whatever the total.


def wall_draw(sc: dict, cat: Catalog, kn: dict[str, float]) -> dict:
    """One draw's first blocking wall (the catalogue given is the draw's)."""
    w = first_hard_wall(scaling_walls(sc, cat))
    return {"knobs": kn, "wall_kw": _fin(w["max_power_kw"]) if w else None, "wall_id": w["id"] if w else None}


def wall_monte_carlo(sc: dict, cat: Catalog, n: int = 100, seed: int = 1) -> dict:
    """First wall of a satellite under n draws (same seed and draws as monte_carlo)."""
    work = copy.deepcopy(cat)
    bases: dict = {}
    draws = []
    for kn in draw_knobs(cat, n, seed):
        apply_assumptions(work, kn, bases)
        draws.append(wall_draw(sc, work, kn))
    return {"draws": draws, "summary": summarise_walls(draws, cat, n, seed)}


def summarise_walls(draws: list[dict], cat: Catalog, n: int, seed: int) -> dict:
    v = [math.inf if d["wall_kw"] is None else d["wall_kw"] for d in draws]
    s = sorted(v)
    rho = [{"id": kn["id"], "rho": spearman([d["knobs"][kn["id"]] for d in draws], v)} for kn in knobs(cat)]
    count: dict[str, int] = {}
    for d in draws:
        if d["wall_id"]:
            count[d["wall_id"]] = count.get(d["wall_id"], 0) + 1
    walls = sorted(({"id": i, "share": c / len(draws)} for i, c in count.items()), key=lambda x: (-x["share"], x["id"]))
    return {
        "n": n,
        "seed": seed,
        "quantiles": [quantile(s, p) for p in PROBS],
        "drivers": sorted(rho, key=lambda x: (-abs(x["rho"]), x["id"])),
        "walls": walls,
    }
