"""Provenance of each catalogue value (catalog.rules.provenance, orbitalsim.provenance).

The TypeScript twin (web/src/engine/__tests__/provenance.test.ts) checks the same shared cases
(data/provenance_cases.json) and the same coverage, so both engines label every value alike.
"""

import json
import re

import pytest

from orbitalsim import load_catalog
from orbitalsim.catalog import data_dir
from orbitalsim.provenance import provenance, value_paths

CAT = load_catalog()
RULES = CAT["rules"]["provenance"]
STATUSES = set(RULES["order"])
REASONS = {"explicit", "custom", "approx", "evidence", "section", "fallback"}
CASES = json.loads((data_dir() / "provenance_cases.json").read_text(encoding="utf-8"))["cases"]
DATE = re.compile(r"^\d{4}(-(0[1-9]|1[0-2]))?$")


def explicit_maps(x, path=()):
    """Every explicit provenance map of the catalogue, with the path of the part or block holding it."""
    if isinstance(x, dict):
        if isinstance(x.get("provenance"), dict) and path and path[0] != "rules":
            yield ".".join(path), x["provenance"]
        for k, v in x.items():
            if k != "provenance":
                yield from explicit_maps(v, (*path, k))
    elif isinstance(x, list):
        for i, e in enumerate(x):
            yield from explicit_maps(e, (*path, e["id"] if isinstance(e, dict) and "id" in e else str(i)))


def test_the_rule_lists_five_statuses_in_both_languages():
    assert RULES["order"] == ["measured", "announced", "extrapolated", "estimated", "speculative"]
    assert set(RULES["statuses"]) == STATUSES
    for s in RULES["statuses"].values():
        assert all(s[k] for k in ("en", "fr", "about", "about_fr"))
    evidence = {p["evidence"]["status"] for v in CAT.values() if isinstance(v, list) for p in v if isinstance(p, dict) and "evidence" in p}
    assert evidence <= set(RULES["by_evidence"])
    for s in [RULES["approx"], RULES["custom"], RULES["fallback"], *RULES["by_evidence"].values(), *RULES["by_section"].values()]:
        assert s in STATUSES


def test_every_value_resolves_to_one_of_the_five_statuses():
    paths = value_paths(CAT)
    assert len(paths) > 400
    assert len(set(paths)) == len(paths)
    for p in paths:
        r = provenance(CAT, p)
        assert r["status"] in STATUSES, p
        assert r["reason"] in REASONS, p
    # Labels are not values.
    assert not any(p.endswith(".year") or p.endswith(".trl") for p in paths)


@pytest.mark.parametrize("case", CASES, ids=[c["path"] for c in CASES])
def test_shared_cases(case):
    r = provenance(CAT, case["path"])
    assert case["path"] in value_paths(CAT)
    assert {k: r[k] for k in ("status", "reason")} == {k: case[k] for k in ("status", "reason")}
    for k in ("source", "date", "checked"):
        assert r.get(k) == case.get(k), k


def test_explicit_entries_name_existing_values_with_valid_status_source_and_date():
    paths = value_paths(CAT)
    maps = list(explicit_maps(CAT))
    assert len(maps) >= 20
    n = 0
    for where, mapping in maps:
        for field, e in mapping.items():
            n += 1
            if field != "*":
                full = f"{where}.{field}"
                assert any(p == full or p.startswith(full + ".") for p in paths), full
            assert e["status"] in STATUSES, (where, field)
            src = e.get("source")
            assert src is None or src in CAT["sources"] or src.startswith("http"), (where, field, src)
            if "date" in e:
                assert DATE.match(e["date"]), (where, field, e["date"])
            assert set(e) <= {"status", "source", "date", "note"}, (where, field)
    assert n >= 80


def test_the_speculative_model_classes_are_speculative_throughout():
    for mid in ("frontier_closed_2026", "fable_5_class", "next_frontier_1e28"):
        for f in ("params_t", "active_fraction", "tokens_t", "mfu"):
            assert provenance(CAT, f"models.{mid}.{f}")["status"] == "speculative"


def test_a_custom_part_is_the_visitors_estimate():
    cat = json.loads(json.dumps(CAT))
    # Started from H100 (explicit and evidence-based statuses): the copy's figures are the visitor's.
    part = dict(next(g for g in cat["gpus"] if g["id"] == "h100"), id="custom_x", custom=True)
    cat["gpus"].append(part)
    assert provenance(cat, "gpus.custom_x.power_kw") == {"path": "gpus.custom_x.power_kw", "status": "estimated", "reason": "custom"}
