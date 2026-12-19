"""Global assumptions: multipliers on the catalogue's most uncertain figures (``catalog.uncertainty``).

Python twin of ``web/src/engine/assumptions.ts``: the same knobs, targets and rounding, so a draw of
the Monte-Carlo (``montecarlo.py``) gives the same catalogue in both engines.
"""

from __future__ import annotations

import copy
from typing import Any

from .catalog import Catalog


def knobs(cat: Catalog) -> list[dict[str, Any]]:
    return cat["uncertainty"]["knobs"]


def resolve_targets(root: Any, path: str) -> list[tuple[Any, Any]]:
    """Every (container, key) a catalogue path names: ``list[]`` walks every item, ``*_suffix`` every key ending so."""
    nodes: list[Any] = [root]
    segs = path.split(".")
    out: list[tuple[Any, Any]] = []
    for i, seg in enumerate(segs):
        last = i == len(segs) - 1
        each = seg.endswith("[]")
        key = seg[:-2] if each else seg
        nxt: list[Any] = []
        for n in nodes:
            if isinstance(n, dict):
                keys = [k for k in n if k.endswith(key[1:])] if key.startswith("*") else ([key] if key in n else [])
                items = [(n, k) for k in keys]
            elif isinstance(n, list) and key.isdigit() and int(key) < len(n):
                items = [(n, int(key))]
            else:
                continue
            for o, k in items:
                v = o[k]
                if last and not each:
                    if isinstance(v, (int, float)) and not isinstance(v, bool):
                        out.append((o, k))
                elif each:
                    if isinstance(v, list):
                        nxt.extend(v)
                else:
                    nxt.append(v)
        nodes = nxt
    return out


def apply_assumptions(cat: Catalog, values: dict[str, float], bases: dict | None = None) -> Catalog:
    """Applies multipliers in place, always from the figures first seen (``bases``), so it can be called again."""
    bases = {} if bases is None else bases
    for k in knobs(cat):
        m = values.get(k["id"], 1.0)
        for t in k["targets"]:
            for o, key in resolve_targets(cat, t["path"]):
                b = bases.setdefault(id(o), (o, {}))[1]
                if key not in b:
                    b[key] = o[key]
                # A divisor is applied as a multiplication by its inverse (same rounding as the TS engine).
                # A per-part weight narrows or widens the knob for that part: m^w (w = 1: the knob as drawn).
                w = o.get(t["weight"], 1) if t.get("weight") else 1
                mw = m if w == 1 else m**w
                o[key] = b[key] * (1 / mw if t["op"] == "div" else mw)
    return cat


def with_assumptions(cat: Catalog, values: dict[str, float]) -> Catalog:
    """A copy of the catalogue with one set of assumptions."""
    return apply_assumptions(copy.deepcopy(cat), values)
