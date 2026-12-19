"""Provenance of each catalogue value: measured, announced, extrapolated, estimated or speculative.

Twin of web/src/engine/provenance.ts. The rule lives in data/catalog.json (``rules.provenance``);
both engines must give the same status for every value (shared cases in data/provenance_cases.json).
Numbers are untouched: this only labels them.
"""

from __future__ import annotations

import re
from typing import Any

from .catalog import Catalog

# Bookkeeping keys: never values.
META = {"$comment", "approx", "sources", "notes", "evidence", "provenance", "id", "name", "custom"}
# Catalogue sections that hold no values.
NOT_VALUES = {"$comment", "version", "sources", "rules"}


def _is_num(x: Any) -> bool:
    if isinstance(x, bool):
        return False
    if isinstance(x, (int, float)):
        return True
    return isinstance(x, list) and len(x) > 0 and all(_is_num(e) for e in x)


def _is_sourced(x: dict) -> bool:
    return any(k in x for k in ("approx", "sources", "evidence", "provenance", "custom"))


def _child(node: Any, seg: str) -> Any:
    if isinstance(node, list):
        for e in node:
            if isinstance(e, dict) and e.get("id") == seg:
                return e
        return node[int(seg)] if seg.isdigit() and int(seg) < len(node) else None
    return node.get(seg) if isinstance(node, dict) else None


def clean_date(d: str | None) -> str | None:
    """'checked 2026-12' -> '2026-12'; anything that is not YYYY or YYYY-MM -> None."""
    m = re.search(r"(\d{4}(?:-\d{2})?)\s*$", d or "")
    return m.group(1) if m else None


def _explicit_in(mapping: dict | None, rel: list[str]) -> dict | None:
    """Exact field, else the longest dotted prefix, else '*'."""
    if not mapping:
        return None
    for i in range(len(rel), 0, -1):
        e = mapping.get(".".join(rel[:i]))
        if e:
            return e
    return mapping.get("*")


def _flagged(approx: Any, rel: list[str]) -> bool:
    return isinstance(approx, list) and any(".".join(rel[: i + 1]) in approx for i in range(len(rel)))


def provenance(cat: Catalog, path: str) -> dict[str, Any]:
    """Provenance of the value at a dotted path, e.g. 'gpus.rubin.power_kw'."""
    segs = path.split(".")
    rules = cat["rules"]["provenance"]
    chain: list[tuple[dict, list[str]]] = []
    node: Any = cat
    for i, seg in enumerate(segs):
        node = _child(node, seg)
        if isinstance(node, dict) and _is_sourced(node) and i < len(segs) - 1:
            chain.append((node, segs[i + 1 :]))
    inner = list(reversed(chain))
    # A custom part's figures are the visitor's, whatever the part it started from.
    if any(obj.get("custom") is True for obj, _ in inner):
        return {"path": path, "status": rules["custom"], "reason": "custom"}
    for obj, rel in inner:
        e = _explicit_in(obj.get("provenance"), rel)
        if e:
            src = cat["sources"].get(e.get("source")) if e.get("source") else None
            out = {"path": path, "status": e["status"], "reason": "explicit"}
            if e.get("source"):
                out["source"] = e["source"]
            own = clean_date(e.get("date"))
            date = own or clean_date(src.get("date") if src else None)
            if date:
                out["date"] = date
                if not own and "checked" in ((src or {}).get("date") or "").lower():
                    out["checked"] = True
            if e.get("note"):
                out["note"] = e["note"]
            return out
    if any(_flagged(obj.get("approx"), rel) for obj, rel in inner):
        return {"path": path, "status": rules["approx"], "reason": "approx"}
    ev = next((obj["evidence"] for obj, _ in inner if isinstance(obj.get("evidence"), dict)), None)
    if ev and ev.get("status") in rules["by_evidence"]:
        return {"path": path, "status": rules["by_evidence"][ev["status"]], "reason": "evidence"}
    if segs[0] in rules["by_section"]:
        return {"path": path, "status": rules["by_section"][segs[0]], "reason": "section"}
    return {"path": path, "status": rules["fallback"], "reason": "fallback"}


def field_provenance(cat: Catalog, section: str, item_id: str | None, field: str) -> dict[str, Any]:
    """Provenance of one field of a part, e.g. ('gpus', 'rubin', 'power_kw'); item_id None for a block."""
    return provenance(cat, ".".join([section, *([item_id] if item_id else []), field]))


def value_paths(cat: Catalog) -> list[str]:
    """Every value of the catalogue (numbers and numeric tables) as dotted paths."""
    skip = set(cat["rules"]["provenance"]["skip"])
    out: list[str] = []

    def walk(x: Any, path: list[str]) -> None:
        if _is_num(x):
            out.append(".".join(path))
        elif isinstance(x, list):
            for i, e in enumerate(x):
                walk(e, [*path, e["id"] if isinstance(e, dict) and isinstance(e.get("id"), str) else str(i)])
        elif isinstance(x, dict):
            for k, v in x.items():
                if k not in META and k not in skip:
                    walk(v, [*path, k])

    for k, v in cat.items():
        if k not in NOT_VALUES:
            walk(v, [k])
    return out


def provenance_counts(cat: Catalog) -> dict[str, int]:
    """How many values have each status, in display order."""
    n = {s: 0 for s in cat["rules"]["provenance"]["order"]}
    for p in value_paths(cat):
        n[provenance(cat, p)["status"]] += 1
    return n
