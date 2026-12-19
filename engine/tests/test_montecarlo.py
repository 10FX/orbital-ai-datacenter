"""Monte-Carlo over the uncertain assumptions: same draws as web/src/engine/montecarlo.ts (docs/MODEL.md §24)."""

import copy
import json
import math
from pathlib import Path

from orbitalsim import load_catalog, load_presets
from orbitalsim.assumptions import apply_assumptions, knobs, resolve_targets, with_assumptions
from orbitalsim.cli import main
from orbitalsim.montecarlo import Mulberry32, draw_knobs, log_triangular, monte_carlo, norm_cdf, quantile, spearman
from orbitalsim.scenario import evaluate_scenario

CAT = load_catalog()
PRESETS = {p["id"]: p for p in load_presets()}

# The knobs of the Assumptions sheet as they were in assumptions.ts before moving into the catalogue (unchanged).
EXPECTED = {
    "launch_price": (0.5, 1.5, [0.2, 2]),
    "solar_w_per_kg": (0.8, 1.3, [0.5, 2]),
    "wing_stiffness": (0.7, 1.4, [0.4, 2.5]),
    "stiffness_floor": (0.5, 1.67, [0.15, 2]),
    "radiator_mass": (0.7, 1.5, [0.4, 2]),
    "gpu_price": (0.7, 1.5, [0.3, 2]),
    "radiation_errors": (0.33, 3, [0.1, 5]),
    "laser_rate": (0.5, 2, [0.25, 4]),
    "mfu": (0.6, 1.2, [0.4, 1.4]),
    "absorbed_flux": (0.4, 1.1, [0.2, 1.5]),
    "gpu_failures": (0.75, 3, [0.25, 4]),
    "atmosphere": (0.1, 1.7, [0.05, 3]),
    "debris_flux": (0.33, 3, [0.2, 5]),
}


def test_mulberry32_matches_the_typescript_generator():
    rng = Mulberry32(1)
    assert [rng.u32() for _ in range(5)] == [2693262067, 11749833, 2265367787, 4213581821, 4159151403]


def test_knobs_keep_their_ranges_and_sliders():
    got = {k["id"]: (k["low"], k["high"], k["slider"]) for k in knobs(CAT)}
    assert list(got) == list(EXPECTED)
    for i, (lo, hi, sl) in EXPECTED.items():
        assert got[i][0] == lo and got[i][1] == hi and list(got[i][2]) == sl, i
        assert sl[0] <= lo < 1 < hi <= sl[1], i
    for k in knobs(CAT):
        for t in k["targets"]:
            assert t["op"] in ("mul", "div")
            assert resolve_targets(CAT, t["path"]), t["path"]


def test_apply_is_from_the_base_and_div_inverts():
    work = copy.deepcopy(CAT)
    bases: dict = {}
    apply_assumptions(work, {"launch_price": 2.0, "radiation_errors": 2.0}, bases)
    apply_assumptions(work, {"launch_price": 2.0, "radiation_errors": 2.0}, bases)
    for a, b in zip(work["launchers"], CAT["launchers"], strict=True):
        assert math.isclose(a["usd_per_kg"], 2 * b["usd_per_kg"])
    (o, key), *_ = resolve_targets(work, "gpus[].see.*_rad_per_event")
    (o0, _), *_ = resolve_targets(CAT, "gpus[].see.*_rad_per_event")
    assert math.isclose(o[key], o0[key] / 2)
    assert with_assumptions(CAT, {}) == CAT


def test_distribution_bounds_mode_and_cdf():
    assert math.isclose(norm_cdf(0), 0.5, abs_tol=1e-7)
    assert math.isclose(norm_cdf(1.959963985), 0.975, abs_tol=1e-7)
    assert log_triangular(0, 0.5, 2) == 0.5 and math.isclose(log_triangular(1, 0.5, 2), 2)
    assert math.isclose(log_triangular(0.5, 0.5, 2), 1)  # symmetric in log: the median is the mode


def test_draws_stay_in_range_and_groups_correlate():
    draws = draw_knobs(CAT, 2000, 7)
    for k in knobs(CAT):
        v = [d[k["id"]] for d in draws]
        assert min(v) >= k["low"] - 1e-12 and max(v) <= k["high"] + 1e-12
    pairs = {("radiation_errors", "gpu_failures"): 0.49, ("atmosphere", "debris_flux"): -0.32, ("launch_price", "mfu"): 0.0}
    for (a, b), want in pairs.items():
        rho = spearman([d[a] for d in draws], [d[b] for d in draws])
        assert abs(rho - want) < 0.07, (a, b, rho)


def test_quantiles_treat_missing_as_infinite():
    assert quantile([1.0, 2.0, 3.0, 4.0], 0.5) == 2.5
    assert quantile([1.0, math.inf], 0.95) is None


def test_one_draw_is_the_engine_under_those_assumptions():
    sc = PRESETS["ref_100kw"]
    before = json.dumps(CAT, sort_keys=True)
    res = monte_carlo(sc, CAT, n=3, seed=5)
    assert json.dumps(CAT, sort_keys=True) == before
    d = res["draws"][2]
    r = evaluate_scenario(sc, with_assumptions(CAT, d["knobs"]))
    assert math.isclose(d["out"]["cost_usd"], r["cost_usd"]["total"], rel_tol=1e-12)


def test_cli_montecarlo(tmp_path: Path, capsys):
    out = tmp_path / "mc.json"
    main(["montecarlo", "ref_100kw", "--n", "20", "--seed", "1", "--json", str(out)])
    assert "Monte-Carlo" in capsys.readouterr().out or out.exists()
    data = json.loads(out.read_text(encoding="utf-8"))
    assert data["summary"]["n"] == 20 and len(data["draws"]) == 20 and "catalog_fingerprint" in data


def test_wall_monte_carlo_matches_the_reference_file():
    """The first scaling wall under the first draws, as written by `orbitalsim reference`."""
    from orbitalsim.montecarlo import wall_monte_carlo

    ref = json.loads((Path(__file__).resolve().parents[2] / "data" / "reference_results.json").read_text())["montecarlo_walls"]
    cat = load_catalog()
    sc = next(p for p in load_presets() if p["id"] == "ref_100kw")
    want = ref["ref_100kw"]["draws"][:3]
    got = wall_monte_carlo(sc, cat, n=3, seed=1)
    for w, g in zip(want, got["draws"], strict=True):
        assert g["wall_id"] == w["wall_id"]
        assert math.isclose(g["wall_kw"], w["wall_kw"], rel_tol=1e-9)
    assert got["summary"]["quantiles"][0] <= got["summary"]["quantiles"][-1]
