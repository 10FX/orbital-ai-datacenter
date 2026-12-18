"""Rules shared by both engines and the three searches (grid, NSGA-II in TypeScript and here).

Which parts a readiness mode allows, what kind of constraint each limit is, and in which verdict
mode it blocks a design. The data lives in ``data/catalog.json`` (``rules``). Python twin of
``web/src/engine/rules.ts``.
"""

from __future__ import annotations

import math
from typing import Any

from .catalog import Catalog

VERDICT_MODES = ("beyond_heritage", "heritage")
READINESS_MODES = ("flown", "announced", "prospective")

# Old names of the optimiser's technology sets (``--tech``), kept so older commands still run.
READINESS_ALIASES = {"current": "announced", "near_term": "prospective"}


# ---- Constraints ------------------------------------------------------------------------------


def constraint_rule(cat: Catalog, id_: str) -> dict[str, Any]:
    """Kind of a limit and the verdict modes where it blocks (every limit id must be in the catalogue)."""
    rules = cat["rules"]
    r = rules["limits"].get(id_)
    if r is None:
        raise KeyError(f'Limit "{id_}" has no entry in catalog.rules.limits')
    blocks = r.get("blocks")
    if blocks is None:
        blocks = rules["constraint_kinds"][r["kind"]]["blocks"]
    return {"kind": r["kind"], "blocks": list(blocks), "cap": bool(r.get("cap", False))}


def classify(limits: list[dict], cat: Catalog) -> list[dict]:
    """Give each limit its kind and blocking modes; soft = does not block by default."""
    for lim in limits:
        r = constraint_rule(cat, lim["id"])
        lim["kind"] = r["kind"]
        lim["blocks"] = r["blocks"]
        lim["soft"] = "beyond_heritage" not in r["blocks"]
        lim["cap"] = r["cap"]
    return limits


def closeness(lim: dict) -> float:
    """How close a limit is, for sorting: a count cap (8 wings) at or under its value is not near anything."""
    return 0.0 if lim.get("cap") and lim["ratio"] <= 1 else lim["ratio"]


def blocks_in(lim: dict, mode: str) -> bool:
    return mode in lim["blocks"]


def exceeded(lim: dict) -> bool:
    """A ratio above 1, or not a number at all."""
    return not (lim["ratio"] <= 1)


def verdict_mode(heritage: bool) -> str:
    return "heritage" if heritage else "beyond_heritage"


def verdict(result: dict, mode: str) -> dict[str, Any]:
    """The one verdict every search uses: blocking limits within 1, and a training run that can happen."""
    violation = 0.0
    over = []
    for lim in result["limits"]:
        if not blocks_in(lim, mode):
            continue
        if exceeded(lim):
            over.append(lim["id"])
        violation += max(0.0, lim["ratio"] - 1) if math.isfinite(lim["ratio"]) else 10.0
    w = result["workload"]
    d = w["train_days"]
    runs = bool(w["feasible"]) and d is not None and math.isfinite(d) and d > 0
    if not runs:
        violation += 10.0
    return {"feasible": not over and runs, "blocking": over, "violation": violation}


# ---- Readiness --------------------------------------------------------------------------------


def status_of(item: dict) -> str:
    """A part with no readiness block (a custom part) is a hypothesis: treated as a concept."""
    ev = item.get("evidence")
    return ev["status"] if ev else "concept"


def allows_status(cat: Catalog, mode: str, status: str) -> bool:
    return status in cat["rules"]["readiness"]["modes"][mode]["statuses"]


def mode_of_status(cat: Catalog, status: str) -> str:
    for m in cat["rules"]["readiness"]["order"]:
        if allows_status(cat, m, status):
            return m
    return "prospective"


def resolve_mode(mode: str) -> str:
    mode = READINESS_ALIASES.get(mode, mode)
    if mode not in READINESS_MODES:
        raise ValueError(f"Unknown readiness mode {mode!r}; one of {READINESS_MODES}")
    return mode


def allowed_ids(cat: Catalog, list_: str, mode: str, search: bool = False) -> list[str]:
    """Ids of a catalogue list allowed by a readiness mode, in catalogue order (``search`` also drops what the optimisers leave out)."""
    skip = set(cat["rules"]["readiness"]["exclude_from_search"]) if search else set()
    return [x["id"] for x in cat[list_] if allows_status(cat, mode, status_of(x)) and x["id"] not in skip]


def search_parts(cat: Catalog, mode: str) -> dict[str, list[str]]:
    """Parts each search may pick in a readiness mode (merchant GPUs only: a captive chip flies only on its maker's satellites)."""
    mode = resolve_mode(mode)
    merchant = {g["id"] for g in cat["gpus"] if g.get("availability") != "captive"}
    return {
        "gpus": [g for g in allowed_ids(cat, "gpus", mode, True) if g in merchant],
        "solar": allowed_ids(cat, "solar", mode, True),
        "radiators": allowed_ids(cat, "radiators", mode, True),
        "isl": allowed_ids(cat, "isl_terminals", mode, True),
        "launchers": allowed_ids(cat, "launchers", mode, True),
        "pmad": allowed_ids(cat, "pmad", mode, True),
        "thrusters": allowed_ids(cat, "thrusters", mode, True),
    }


def part_readiness(sc: dict, cat: Catalog) -> list[dict]:
    """Readiness of every part a design flies (auxiliaries at their defaults when left on auto) and of the cooling loop."""
    from .satellite import parts_of

    s = sc["satellite"]
    p = parts_of(s, cat)
    ids = [
        ("gpus", s["gpu"]),
        ("hosts", p["host"]),
        ("solar", s["solar"]),
        ("radiators", s["radiator"]),
        ("batteries", s["battery"]),
        ("pmad", p["pmad"]),
        ("adcs", p["adcs"]),
        ("avionics", p["avionics"]),
        ("downlinks", p["downlink"]),
        ("isl_terminals", s["isl"]),
        ("thrusters", s["thruster"]),
        ("launchers", s["launcher"]),
    ]
    out = []
    for list_, id_ in ids:
        item = next((x for x in cat.get(list_, []) if x["id"] == id_), None)
        if item is None:
            continue
        status = status_of(item)
        trl = item["evidence"]["trl"] if item.get("evidence") else 1
        out.append({"list": list_, "id": id_, "name": item["name"], "status": status, "trl": trl, "mode": mode_of_status(cat, status)})
    for sys in cat["rules"]["readiness"]["systems"]:
        ev = cat.get(sys, {}).get("evidence")
        if ev:
            status = ev["status"]
            out.append({"list": sys, "id": sys, "name": sys, "status": status, "trl": ev["trl"], "mode": mode_of_status(cat, status)})
    return out


def scenario_readiness(sc: dict, cat: Catalog) -> dict[str, Any]:
    """The strictest readiness mode a design satisfies, and the parts that set it (the least mature ones)."""
    parts = part_readiness(sc, cat)
    order = cat["rules"]["readiness"]["order"]
    worst = max((x["mode"] for x in parts), key=order.index, default=order[0])
    return {"mode": worst, "parts": parts, "weakest": [x for x in parts if x["mode"] == worst and worst != order[0]]}


def satisfies(sc: dict, cat: Catalog, mode: str) -> bool:
    mode = resolve_mode(mode)
    return all(allows_status(cat, mode, x["status"]) for x in part_readiness(sc, cat))
