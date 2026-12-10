"""Radiation model: environment tables, shielding, single-event effects and restarts."""

import copy

from orbitalsim import evaluate_scenario, load_catalog, load_presets
from orbitalsim.radiation import dose_rate, restart_waste, shield_thickness_mm, solar_degradation

CAT = load_catalog()
PRESETS = {p["id"]: p for p in load_presets()}
RUBIN = next(g for g in CAT["gpus"] if g["id"] == "rubin")


def test_dose_matches_suncatcher_at_650_km():
    # Suncatcher: ~150 rad(Si)/year at 650 km dawn-dusk SSO behind 10 mm Al.
    d = dose_rate(650, 98, 10, CAT)["total"]
    assert 100 < d < 250


def test_dose_grows_with_altitude_and_falls_with_shielding():
    alts = [dose_rate(h, 98, 10, CAT)["total"] for h in (450, 600, 800, 1000, 1400)]
    assert alts == sorted(alts)
    assert alts[-1] > 20 * alts[1]  # the inner belt
    thick = [dose_rate(800, 98, t, CAT)["total"] for t in (1, 3, 10, 30)]
    assert thick == sorted(thick, reverse=True)


def test_saa_dominates_the_proton_dose_in_low_orbit():
    env = CAT["radiation"]["environment"]
    i98 = env["inclinations_deg"].index(98)
    i600 = env["altitudes_km"].index(600)
    assert env["saa_share_proton_50mev"][i98][i600] > 0.8


def test_one_kg_per_gpu_is_about_7_mm_on_a_full_rack():
    sh = shield_thickness_mm({"gpu_count": 72, "shielding_kg_per_gpu": 1.0}, RUBIN, CAT)
    assert 6 < sh["added_mm"] < 8


def test_restart_model_reproduces_llama3_on_the_ground():
    # Llama 3: 419 unexpected interruptions in 54 days on 16,384 GPUs, >90 % effective training time.
    per_gpu_yr = 419 / 54 * 365.25 / 16384
    w = restart_waste(16384, {"interrupts_per_gpu_yr": per_gpu_yr, "sdc_per_gpu_yr": 0.0}, CAT)
    assert 0.85 < w["goodput"] < 0.93


def test_restart_waste_grows_with_the_synchronous_group():
    sat = evaluate_scenario(PRESETS["ref_100kw"], CAT)["sat"]
    small = restart_waste(600, sat["radiation"], CAT)
    big = restart_waste(20000, sat["radiation"], CAT)
    assert big["waste"] > 3 * small["waste"]
    assert small["marginal"] < 1 < big["marginal"]


def test_reference_satellite_survives_its_dose_but_not_at_1400_km():
    sc = copy.deepcopy(PRESETS["ref_100kw"])
    tid = next(lim for lim in evaluate_scenario(sc, CAT)["limits"] if lim["id"] == "tid_lifetime")
    assert tid["ratio"] < 1
    sc["satellite"]["altitude_km"] = 1400
    tid = next(lim for lim in evaluate_scenario(sc, CAT)["limits"] if lim["id"] == "tid_lifetime")
    assert tid["ratio"] > 1


def test_solar_cells_wear_faster_in_the_belts():
    assert abs(solar_degradation(0.025, 600, 98, CAT) - 0.025) < 1e-9
    assert solar_degradation(0.025, 1400, 98, CAT) > 0.05


def test_tables_cover_the_optimiser_shielding_range():
    # 12 kg per GPU (the optimiser's maximum) on a full Rubin rack stays inside the tables.
    sh = shield_thickness_mm({"gpu_count": 72, "shielding_kg_per_gpu": 12.0}, RUBIN, CAT)
    assert sh["total_mm"] <= CAT["radiation"]["environment"]["thickness_mm_al"][-1]
    assert dose_rate(800, 98, 90, CAT)["total"] < dose_rate(800, 98, 50, CAT)["total"]
