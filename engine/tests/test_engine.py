"""Sanity checks against the research figures (docs/MODEL.md) and engine invariants."""

import copy
import math

import pytest

from orbitalsim import evaluate_satellite, evaluate_scenario, load_catalog, load_presets, scaling_walls
from orbitalsim.optimize import explore, pareto
from orbitalsim.orbit import eclipse_fraction, sso_inclination_deg
from orbitalsim.rules import closeness

CAT = load_catalog()
PRESETS = {p["id"]: p for p in load_presets()}


def ref():
    return copy.deepcopy(PRESETS["ref_100kw"])


def test_sso_inclination_matches_textbook():
    # ~97.8 deg at 600 km, ~98.2 deg at 700 km
    assert sso_inclination_deg(600, CAT) == pytest.approx(97.79, abs=0.05)
    assert sso_inclination_deg(700, CAT) == pytest.approx(98.19, abs=0.05)


def test_eclipse_geometry():
    # beta = 0 at 550 km: ~35.7 min of a 95.6 min orbit (~0.37)
    assert eclipse_fraction(550, 0, 6371) == pytest.approx(0.374, abs=0.005)
    # above the critical beta there is no eclipse
    assert eclipse_fraction(600, 70, 6371) == 0


def test_reference_satellite_matches_research():
    s = evaluate_satellite(ref()["satellite"], CAT)
    assert 37 <= s["kpi"]["kg_per_kw"] <= 44  # ~37-40 kg/kW in the research
    assert 140 <= s["kpi"]["l_per_kw"] <= 180  # ~165 L/kW stowed
    assert 7.5 <= s["kpi"]["m2_per_kw"] <= 10.0  # ~8.7 m2/kW deployed with wings calibrated on iROSA (research: ~6)
    assert 95 <= s["area_m2"]["radiators"] <= 120  # ~105 m2, AI1 announces 110 m2
    assert 1.25 <= s["power"]["array_bol_kw"] / s["power"]["compute_kw"] <= 1.4  # 1.35 kW BOL per kW
    assert s["launch"]["binding"] == "mass"  # Falcon 9 is mass-limited
    assert 0.01 <= s["mass_kg"]["propellant"] / s["mass_kg"]["total"] <= 0.03  # 1-2 %


def test_wing_stiffness_law_matches_flown_wings():
    from orbitalsim.orbit import wing_mode_hz

    solar = CAT["solar"][0]
    # ROSA flight experiment on the ISS (2017): 4.67 m x 1.67 m blanket, ~0.40 Hz measured on orbit.
    assert wing_mode_hz(solar, (4.67 * 1.67 * solar["aspect_ratio"]) ** 0.5) == pytest.approx(0.40, rel=0.05)
    # ISS 2A wing (on-orbit modal test, 2009): ~310 m2 of blankets, 0.060 Hz out of plane. Not fitted.
    assert wing_mode_hz(solar, (310 * solar["aspect_ratio"]) ** 0.5) == pytest.approx(0.060, rel=0.15)


def test_first_physical_wall_of_a_single_satellite_is_wing_stiffness_with_eight_wings():
    from orbitalsim.scenario import first_hard_wall

    walls = scaling_walls(ref(), CAT)
    # Heritage (more wing than the ISS, ~340 kW) is shown but soft: it does not stop growth.
    assert next(w for w in walls if w["id"] == "deployed_area")["soft"]
    first = first_hard_wall(walls)
    # Floor 0.06 Hz (ISS wings in flight), up to 8 wings: ~360 kW, close to SpaceX's 250 kW+ announcement.
    assert first["id"] == "solar_wing_stiffness"
    assert 280 <= first["max_power_kw"] <= 450


def test_station_walls_follow_the_research():
    walls = {w["id"]: w for w in scaling_walls(PRESETS["station_100mw"], CAT)}
    assert 5_000 <= walls["station_mass"]["max_power_kw"] <= 15_000  # ~10 MW (ISS size)
    assert 60_000 <= walls["station_span"]["max_power_kw"] <= 160_000  # ~100 MW (~800 m)


def test_gpt6_class_training_needs_about_330_rubin_per_replica():
    # 8T parameters x 12 bytes (FP8 weights, Muon-class optimiser) / 288 GB of HBM4
    r = evaluate_scenario(PRESETS["hybrid_diloco"], CAT)
    assert r["workload"]["min_gpus_per_replica"] == pytest.approx(334, abs=5)
    assert r["workload"]["fits_in_node"]


def test_hybrid_diloco_gpu_days_match_the_flop_count():
    r = evaluate_scenario(PRESETS["hybrid_diloco"], CAT)
    # GPT-6 class: ~9.3e26 FLOP. Rubin at the model's FP8/FP4 mix ~21 PFLOPS, 30 % MFU, 95 % availability,
    # DiLoCo ~0.9 -> ~2e6 GPU-days of useful time. Radiation restarts cost ~1/3 in 2,100-GPU groups.
    goodput = r["radiation"]["goodput"]
    assert 0.5 < goodput < 0.9
    gpu_days = r["fleet"]["gpus"] * r["workload"]["train_days"] * goodput
    assert 1.6e6 <= gpu_days <= 2.6e6


def test_constellation_sync_is_bandwidth_bound():
    r = evaluate_scenario(PRESETS["constellation_sync"], CAT)
    assert r["first"]["id"] == "isl_bandwidth"
    assert r["first"]["ratio"] > 50  # ~40 Tbit/s needed vs 0.4 provided


@pytest.mark.parametrize("pid", list(PRESETS))
def test_every_preset_is_finite_and_sorted(pid):
    r = evaluate_scenario(PRESETS[pid], CAT)
    assert math.isfinite(r["sat"]["mass_kg"]["total"]) and r["sat"]["mass_kg"]["total"] > 0
    # Sorted by closeness: a count allowed up to its cap (8 wings) reached exactly is not "near a limit".
    near = [closeness(lim) for lim in r["limits"]]
    assert near == sorted(near, reverse=True)
    assert sum(v for k, v in r["sat"]["mass_kg"].items() if k != "total") == pytest.approx(r["sat"]["mass_kg"]["total"])


def test_hotter_radiators_are_smaller():
    cold = ref()
    cold["satellite"]["radiator_temp_k"] = 320
    a_cold = evaluate_satellite(cold["satellite"], CAT)["area_m2"]["radiators"]
    a_hot = evaluate_satellite(ref()["satellite"], CAT)["area_m2"]["radiators"]
    assert a_cold > a_hot * 1.3


def test_more_wings_push_back_the_stiffness_wall():
    from orbitalsim.scenario import evaluate_satellite

    # f ~ 1/L and L ~ 1/sqrt(wings): four wings are sqrt(2) stiffer than two at the same area.
    two, four = ref()["satellite"], {**ref()["satellite"], "solar_wings": 4}
    two = {**two, "solar_wings": 2}
    f2 = evaluate_satellite(two, CAT)["geometry"]["wing_mode_hz"]
    f4 = evaluate_satellite(four, CAT)["geometry"]["wing_mode_hz"]
    assert f4 / f2 == pytest.approx(2**0.5, rel=1e-6)


def test_explore_returns_a_pareto_front():
    grid = {"satellite.gpu_count": [20, 55, 110], "satellite.solar_wings": [2, 4]}
    rows = explore(ref(), CAT, grid)
    front = pareto(rows)
    assert len(rows) == 6 and front
    assert all(r["feasible"] for r in front)


def test_zero_hand_set_solar_or_radiator_is_a_limit_not_auto():
    d = copy.deepcopy(ref()["satellite"])
    d["solar_kw"] = 0
    d["radiator_m2"] = 0
    s = evaluate_satellite(d, CAT)
    assert not s["sizing"]["solar_kw"]["auto"]
    assert not s["sizing"]["radiator_m2"]["auto"]
    assert s["sizing"]["radiator_m2"]["installed"] == 0
    assert math.isfinite(s["thermal"]["junction_k"])
    sc = ref()
    sc["satellite"] = d
    lim = {x["id"]: x["ratio"] for x in evaluate_scenario(sc, CAT)["limits"]}
    assert lim["junction_temp"] > 1 and lim["power_supply"] > 1


def test_body_mounted_radiators_only_fit_small_satellites():
    """One-sided panels on the bus walls: enough for a ~1 kW demonstrator, not for a 100 kW satellite."""
    import copy

    sc = copy.deepcopy(ref())
    sc["satellite"].update(radiator="single_sided", gpu_count=72)
    lim = next(x for x in evaluate_scenario(sc, CAT)["limits"] if x["id"] == "body_radiator_area")
    assert lim["ratio"] > 1
    sc["satellite"].update(gpu_count=1, gpu="h100")
    small = next(x for x in evaluate_scenario(sc, CAT)["limits"] if x["id"] == "body_radiator_area")
    assert small["ratio"] < lim["ratio"]


def test_battery_is_sized_for_its_end_of_life_capacity():
    cat = load_catalog()
    sc = copy.deepcopy(next(p for p in load_presets() if p["id"] == "ref_100kw"))
    sat = evaluate_satellite(sc["satellite"], cat)
    assert 0.75 < sat["battery"]["eol_share"] < 0.95
    sc["satellite"]["lifetime_years"] = 1
    young = evaluate_satellite(sc["satellite"], cat)
    assert young["battery"]["eol_share"] > sat["battery"]["eol_share"]


@pytest.mark.parametrize(("planes", "per_plane", "needed"), [(1, 2, 1), (2, 23, 3), (4, 23, 4), (12, 47, 4)])
def test_simultaneous_optical_links(planes, per_plane, needed):
    sc = ref()
    sc["fleet"].update(layout="walker", planes=planes, per_plane=per_plane)
    for count in (needed - 1, needed):
        sc["satellite"]["isl_count"] = count
        check = next(limit for limit in evaluate_scenario(sc, CAT)["limits"] if limit["id"] == "isl_terminals")
        assert check["value"] == needed
        assert not check["soft"]
        assert (check["ratio"] > 1) == (count < needed)


def _with_strategy(preset: str, strategy: str) -> dict:
    sc = copy.deepcopy(PRESETS[preset])
    sc["strategy"] = strategy
    return sc


def test_sparseloco_sends_far_less_than_diloco_at_the_same_quality():
    d = evaluate_scenario(_with_strategy("hybrid_diloco", "diloco"), CAT)["workload"]
    s = evaluate_scenario(_with_strategy("hybrid_diloco", "sparseloco"), CAT)["workload"]
    # 6 replicas: 5 x 0.27 bit gathered vs 2 x 5/6 x 4 bits on a ring.
    assert s["required_gbps_per_node"] == pytest.approx(d["required_gbps_per_node"] * 5 * 0.27 / (2 * 5 / 6 * 4))
    assert s["efficiency"] == pytest.approx(d["efficiency"])


def test_pipeline_split_opens_constellations_too_small_for_the_model():
    sync = evaluate_scenario(_with_strategy("constellation_sync", "sync"), CAT)["workload"]
    pipe = evaluate_scenario(_with_strategy("constellation_sync", "pipeline"), CAT)
    w = pipe["workload"]
    assert not w["fits_in_node"] and w["feasible"]
    assert "1/8" in w["note"]  # 0.31 Tbit/s of lasers: the activations are compressed
    assert w["required_gbps_per_node"] <= w["provided_gbps_per_node"]
    assert w["train_days"] < sync["train_days"] / 100
    # Failure domain = one pipeline, not the whole fleet.
    assert pipe["radiation"]["domain_gpus"] < pipe["fleet"]["gpus"] / 10


def test_pipeline_over_short_range_optics_needs_no_compression():
    w = evaluate_scenario(_with_strategy("suncatcher_cluster", "pipeline"), CAT)["workload"]
    assert "uncompressed" in w["note"]


def test_pipeline_falls_back_to_sparseloco_when_the_model_fits():
    s = evaluate_scenario(_with_strategy("hybrid_diloco", "sparseloco"), CAT)["workload"]
    p = evaluate_scenario(_with_strategy("hybrid_diloco", "pipeline"), CAT)["workload"]
    assert p["train_days"] == s["train_days"] and p["required_gbps_per_node"] == s["required_gbps_per_node"]
