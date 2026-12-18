"""Constraint kinds, readiness modes, the training window and the wing-count rule (catalog rules)."""

import copy
import json

import pytest

from orbitalsim import evaluate_scenario, load_catalog, load_presets, scaling_walls
from orbitalsim.catalog import data_dir
from orbitalsim.constellation import design_space
from orbitalsim.rules import (
    allowed_ids,
    constraint_rule,
    part_readiness,
    resolve_mode,
    satisfies,
    scenario_readiness,
    search_parts,
    verdict,
)
from orbitalsim.scenario import first_hard_wall

CAT = load_catalog()
PRESETS = {p["id"]: p for p in load_presets()}
PROJECTS = [p["design"] for p in json.loads((data_dir() / "projects.json").read_text(encoding="utf-8"))["projects"] if p.get("design")]


def _limit(res: dict, id_: str) -> dict:
    return next(lim for lim in res["limits"] if lim["id"] == id_)


def test_every_emitted_limit_has_a_kind_and_blocks_where_its_kind_says():
    for sc in list(PRESETS.values()) + PROJECTS:
        for lim in evaluate_scenario(sc, CAT)["limits"]:
            rule = constraint_rule(CAT, lim["id"])
            assert lim["kind"] == rule["kind"] and lim["blocks"] == rule["blocks"], lim["id"]
            assert lim["soft"] == ("beyond_heritage" not in rule["blocks"])


def test_heritage_markers_block_only_in_heritage_mode_and_obsolescence_never():
    for id_ in ("deployed_area", "station_mass", "debris_sat", "station_debris"):
        assert constraint_rule(CAT, id_)["blocks"] == ["heritage"], id_
    assert constraint_rule(CAT, "obsolescence")["blocks"] == []
    for id_ in ("launch_mass", "solar_wing_stiffness", "solar_wing_count", "training_window", "budget"):
        assert sorted(constraint_rule(CAT, id_)["blocks"]) == ["beyond_heritage", "heritage"], id_
    sc = copy.deepcopy(PRESETS["ref_100kw"])
    sc["satellite"]["lifetime_years"] = 15
    res = evaluate_scenario(sc, CAT)
    assert _limit(res, "obsolescence")["ratio"] > 1
    for mode in ("heritage", "beyond_heritage"):
        assert "obsolescence" not in verdict(res, mode)["blocking"]


def test_readiness_modes_nest_and_flown_means_flown():
    flown, announced, prospective = (search_parts(CAT, m) for m in ("flown", "announced", "prospective"))
    for k in flown:
        assert flown[k], k
        assert set(flown[k]) <= set(announced[k]) <= set(prospective[k]), k
    assert flown["gpus"] == ["h100"]
    assert "pmad_100v" in flown["pmad"] and "xr5_xenon" in flown["thrusters"]
    assert "rubin" in announced["gpus"] and "rubin" not in flown["gpus"]
    assert "future_200" not in allowed_ids(CAT, "launchers", "prospective", search=True)
    assert resolve_mode("current") == "announced" and resolve_mode("near_term") == "prospective"
    with pytest.raises(ValueError):
        resolve_mode("magic")


def test_design_spaces_follow_the_readiness_mode():
    names = [v.name for v in design_space("flown", CAT)]
    assert names[-2:] == ["pmad", "thruster"]
    assert names == [v.name for v in design_space(cat=CAT)]  # same variables, same order in every mode
    gpu = next(v for v in design_space("flown", CAT) if v.name == "gpu")
    assert list(gpu.options) == ["h100"]
    wings = next(v for v in design_space("announced", CAT) if v.name == "solar_wings")
    assert wings.hi == CAT["limits"]["max_solar_wings"]


def test_a_design_is_as_ready_as_its_least_mature_part():
    for sc in PRESETS.values():
        r = scenario_readiness(sc, CAT)
        order = CAT["rules"]["readiness"]["order"]
        assert max(order.index(p["mode"]) for p in part_readiness(sc, CAT)) == order.index(r["mode"])
        assert satisfies(sc, CAT, r["mode"]) and satisfies(sc, CAT, "prospective")


def test_training_window_blocks_a_run_longer_than_the_fleet_and_renewals_are_paid():
    sc = copy.deepcopy(PRESETS["biggest_starship"])
    res = evaluate_scenario(sc, CAT)
    w = _limit(res, "training_window")
    life = sc["satellite"]["lifetime_years"]
    assert w["value"] == pytest.approx(res["workload"]["train_days"])
    assert w["limit"] == pytest.approx(365.25 * (life - res["fleet"]["launch_years"]))
    assert w["ratio"] > 1 and "training_window" in verdict(res, "beyond_heritage")["blocking"]
    sc["renewals"] = 1
    res2 = evaluate_scenario(sc, CAT)
    w2 = _limit(res2, "training_window")
    assert w2["limit"] == pytest.approx(365.25 * (2 * life - res["fleet"]["launch_years"]))
    assert w2["ratio"] < 1
    assert res2["cost_usd"]["total"] == pytest.approx(2 * res["cost_usd"]["total"], rel=1e-9)


def test_eight_wings_is_the_most_one_satellite_carries():
    sc = copy.deepcopy(PRESETS["ref_100kw"])
    sc["satellite"]["solar_wings"] = 12
    res = evaluate_scenario(sc, CAT)
    lim = _limit(res, "solar_wing_count")
    assert lim["limit"] == CAT["limits"]["max_solar_wings"] == 8
    assert lim["ratio"] == pytest.approx(1.5)
    assert "solar_wing_count" in verdict(res, "beyond_heritage")["blocking"]
    for p in PRESETS.values():
        assert p["satellite"]["solar_wings"] <= 8, p["id"]


def test_scaling_walls_grow_with_exactly_the_maximum_wing_count():
    sc = PRESETS["ref_100kw"]
    walls = scaling_walls(sc, CAT)
    assert all(w["id"] != "solar_wing_count" for w in walls)
    first = first_hard_wall(walls)
    assert first["id"] == "solar_wing_stiffness"
    eight = copy.deepcopy(sc)
    eight["satellite"]["solar_wings"] = 8
    assert first_hard_wall(scaling_walls(eight, CAT))["max_power_kw"] == pytest.approx(first["max_power_kw"])
