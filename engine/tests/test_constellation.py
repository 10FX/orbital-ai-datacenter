"""Constellation optimiser: encoding, constraints, a small NSGA-II run and the committed front."""

import copy
import json

import pytest

from orbitalsim import evaluate_scenario, load_catalog, load_presets
from orbitalsim.catalog import data_dir
from orbitalsim.constellation import archetype_seeds, assess, decode, design_space, encode, export_result, highlights, optimise
from orbitalsim.rules import satisfies
from orbitalsim.scenario import diloco_replica_factor

CAT = load_catalog()
PRESETS = {p["id"]: p for p in load_presets()}
BASE = PRESETS["hybrid_diloco"]


def test_diloco_replica_factor_follows_the_scaling_law_paper():
    assert diloco_replica_factor(1, CAT) == 1
    assert 0.88 <= diloco_replica_factor(8, CAT) <= 0.94  # a few % worse at 8 replicas
    assert diloco_replica_factor(64, CAT) < diloco_replica_factor(8, CAT)


def test_cluster_spacing_limit_catches_overlapping_stations():
    sc = copy.deepcopy(BASE)
    sc["fleet"]["cluster_spacing_km"] = 0.05  # 50 m between ~170 m stations
    lim = next(lim for lim in evaluate_scenario(sc, CAT)["limits"] if lim["id"] == "cluster_spacing")
    assert lim["ratio"] > 1


def test_encode_decode_round_trip_on_archetypes():
    space = design_space()
    for sc in archetype_seeds(BASE):
        back = decode(encode(sc, space), space, BASE)
        assert back["node"] == sc["node"]
        assert back["satellite"]["gpu_count"] == sc["satellite"]["gpu_count"]
        assert back["fleet"]["planes"] * back["fleet"]["per_plane"] == sc["fleet"]["per_plane"]
        assert back["strategy"] == sc["strategy"]


def test_research_hybrid_is_feasible_within_heritage():
    a = assess(BASE, CAT, strict=True)
    assert a["violation"] == 0
    cost, days, margin = a["objectives"]
    assert 120 <= days <= 300 and margin < 1  # GPT-6 class (~9e26 FLOP): ~7 months once radiation restarts are counted


def test_sync_constellation_is_infeasible():
    assert assess(PRESETS["constellation_sync"], CAT, strict=False)["violation"] > 0


def test_small_run_finds_feasible_stations():
    res = optimise(
        BASE, CAT, strict=True, pop_size=40, generations=15, seeds=(1,), refine_targets=(100,), refine_pop=30, refine_generations=10
    )
    assert res.front, "no feasible design found"
    assert all(d["margin"] <= 1 and not d["soft_over"] for d in res.front)
    out = export_result(res, BASE)
    assert out["designs"] and out["highlights"]
    d = out["designs"][out["highlights"][0]["index"]]
    sc = copy.deepcopy(BASE)
    for k, v in d["patch"].items():
        sc[k] = {**sc[k], **v} if isinstance(v, dict) else v
    assert evaluate_scenario(sc, CAT)["workload"]["train_days"] == pytest.approx(d["train_days"], rel=1e-3)


def _committed_studies():
    data = json.loads((data_dir() / "pareto_frontier.json").read_text(encoding="utf-8"))
    base = PRESETS[data["base_preset"]]
    studies = [(r, key, mode) for r, study in data["readiness"].items() for key, mode in study["modes"].items()]
    return data, base, studies


def _apply(base: dict, patch: dict) -> dict:
    sc = copy.deepcopy(base)
    for k, v in patch.items():
        sc[k] = {**sc[k], **v} if isinstance(v, dict) else v
    return sc


def test_committed_front_is_consistent_with_the_engine():
    """data/pareto_frontier.json must match the current catalogue (re-run `orbitalsim optimise` otherwise)."""
    data, base, studies = _committed_studies()
    assert data["default_readiness"] in data["readiness"]
    assert {r for r, _, _ in studies} == {"flown", "announced"}
    for r, key, mode in studies:
        assert mode["tech"] == r and mode["highlights"], (r, key)
        for h in mode["highlights"]:
            d = mode["designs"][h["index"]]
            a = assess(_apply(base, d["patch"]), CAT, strict=mode["strict"])
            assert a["violation"] == 0, (r, key, h["label"])
            assert a["objectives"][0] == pytest.approx(d["cost_busd"], rel=2e-3)
            assert a["objectives"][1] == pytest.approx(d["train_days"], rel=2e-3)
    # Within heritage, a GPT-6 class run in ~2 months takes a couple of dozen ISS-sized stations; in ~6 months, a handful.
    heritage = next(m for r, k, m in studies if r == "announced" and k == "heritage")
    pick = next(heritage["designs"][h["index"]] for h in heritage["highlights"] if "60 days" in h["label"])
    assert pick["node_type"] == "station" and 8 <= pick["nodes"] <= 30 and 3 <= pick["node_mw"] <= 10
    pick = next(heritage["designs"][h["index"]] for h in heritage["highlights"] if "180 days" in h["label"])
    assert pick["node_type"] == "station" and 2 <= pick["nodes"] <= 12 and 3 <= pick["node_mw"] <= 10


def test_every_published_design_keeps_its_readiness_and_its_training_window():
    """Each design uses only parts its study allows, and its run ends before the first satellite retires."""
    _, base, studies = _committed_studies()
    for r, key, mode in studies:
        for d in mode["designs"]:
            sc = _apply(base, d["patch"])
            assert satisfies(sc, CAT, r), (r, key, d["patch"])
            res = evaluate_scenario(sc, CAT)
            window = next(lim for lim in res["limits"] if lim["id"] == "training_window")
            assert window["ratio"] <= 1, (r, key, d["train_days"], window["limit"])
            assert d["patch"].get("satellite", {}).get("solar_wings", base["satellite"]["solar_wings"]) <= 8
    # With flown parts only (H100), no run under the budget ends within six months.
    flown = [m for r, _, m in studies if r == "flown"]
    for m in flown:
        assert all(_apply(base, d["patch"])["satellite"]["gpu"] == "h100" for d in m["designs"])
        assert min(d["train_days"] for d in m["designs"]) > 180


def test_highlights_pick_cheapest_under_target():
    front = [
        {"train_days": 50, "cost_busd": 5, "run_cost_busd": 0.2},
        {"train_days": 55, "cost_busd": 4, "run_cost_busd": 0.15},
        {"train_days": 90, "cost_busd": 3, "run_cost_busd": 0.2},
    ]
    picks = {p["label"]: p["index"] for p in highlights(front)}
    assert picks["Train in ≤ 60 days"] == 1
    assert picks["Train in ≤ 100 days"] == 2
