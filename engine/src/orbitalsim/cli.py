"""Command line: `orbitalsim presets | evaluate | walls | explore | montecarlo | optimise | czml | reference`."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .catalog import data_dir, load_catalog, load_presets
from .export import dumps, reference_results, to_czml
from .montecarlo import OUTPUTS, PROBS, monte_carlo
from .optimize import explore, pareto
from .robust import add_robust
from .scenario import evaluate_scenario, scaling_walls
from .version import stamp


def _scenario(arg: str, presets: list[dict]) -> dict:
    for p in presets:
        if p["id"] == arg:
            return p
    path = Path(arg)
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    sys.exit(f"Unknown preset or file: {arg}. Try `orbitalsim presets`.")


def _fmt(x: float | None, unit: str = "", digits: int = 1) -> str:
    if x is None:
        return "—"
    return f"{x:,.{digits}f}{unit}"


def print_report(sc: dict, res: dict) -> None:
    s, n, f, w = res["sat"], res["node"], res["fleet"], res["workload"]
    print(f"\n== {sc.get('name', 'scenario')} ==")
    print(
        f"Satellite: {_fmt(s['power']['compute_kw'], ' kW')} compute, {_fmt(s['mass_kg']['total'] / 1000, ' t', 2)}, "
        f"{_fmt(s['kpi']['kg_per_kw'], ' kg/kW')}, {_fmt(s['kpi']['l_per_kw'], ' L/kW', 0)}, "
        f"{_fmt(s['kpi']['m2_per_kw'], ' m²/kW', 2)}"
    )
    print(
        f"           solar {_fmt(s['area_m2']['solar'], ' m²', 0)}, radiators {_fmt(s['area_m2']['radiators'], ' m²', 0)}, "
        f"{s['launch']['per_launch']} per launch ({s['launch']['binding']}-limited)"
    )
    print(f"Node:      {n['type']} × {n['cells']} cells, {_fmt(n['power_kw'] / 1000, ' MW', 2)}, span {_fmt(n['span_m'], ' m', 0)}")
    print(f"Fleet:     {f['nodes']} nodes, {f['gpus']:,} GPUs, {_fmt(f['power_mw'], ' MW', 1)}, {f['launches']} launches")
    print(f"Model:     {w['name']}: {_fmt(w['train_days'], ' days', 0)} (efficiency {w['efficiency']:.3f})")
    r, rr = s["radiation"], res["radiation"]
    print(
        f"Radiation: {_fmt(r['dose_rad_per_yr'], ' rad/yr', 0)} behind {_fmt(r['shield_mm'], ' mm Al')} "
        f"({_fmt(r['saa_share'] * 100, ' % in the SAA', 0)}), {_fmt(r['design_krad'], ' krad', 2)} over life x2 "
        f"vs {r['tid_tolerance_krad']} krad; {_fmt(rr['interrupts_per_day'], ' crashes/day', 1)} in a "
        f"{rr['domain_gpus']:,}-GPU group, goodput {rr['goodput']:.1%}"
    )
    print(
        f"Cost:      {_fmt(res['cost_usd']['total'] / 1e9, ' B USD', 2)}, "
        f"{_fmt(res['cost_usd']['vs_ground'], '× ground', 2)} per MW over 20 years"
    )
    print("\nLimits (most constraining first):")
    for lim in res["limits"]:
        flag = "EXCEEDED" if lim["ratio"] > 1 else ("tight" if lim["ratio"] > 0.8 else "ok")
        print(
            f"  {lim['ratio']:7.2f}  {flag:8s}  {lim['label']}  ({lim['value']:.3g} / {lim['limit']:.3g} {lim['unit']})"
            f"{'  [approx]' if lim['approx'] else ''}"
        )


def _optimise_one(job: tuple) -> tuple:
    """One NSGA-II study (readiness mode x verdict mode); top-level so it can run in a worker process."""
    from .constellation import TARGET_DAYS, export_result, optimise

    base, cat, readiness, key, strict, pop, gens, seeds, points = job
    res = optimise(
        base,
        cat,
        strict=strict,
        pop_size=pop,
        generations=gens,
        seeds=seeds,
        tech=readiness,
        refine_targets=TARGET_DAYS,
        verbose=False,
    )
    return readiness, key, res.evaluations, export_result(res, base, max_points=points)


def _optimise(args, cat, presets) -> None:
    from concurrent.futures import ProcessPoolExecutor

    from .rules import resolve_mode

    base = _scenario(args.base, presets)
    seeds = tuple(range(1, args.seeds + 1))
    readiness = [resolve_mode(args.tech)] if args.tech else ["flown", "announced"]
    jobs = [
        (base, cat, r, key, strict, args.pop, args.gens, seeds, args.points)
        for r in readiness
        for key, strict in (("heritage", True), ("beyond_heritage", False))
    ]
    print(f"NSGA-II, population {args.pop}, {args.gens} generations, seeds {seeds}, readiness {readiness}, {args.jobs} processes")
    out_modes: dict[str, dict] = {r: {"modes": {}} for r in readiness}
    if args.jobs > 1:
        with ProcessPoolExecutor(max_workers=args.jobs) as pool:
            done = list(pool.map(_optimise_one, jobs))
    else:
        done = [_optimise_one(j) for j in jobs]
    for r, key, evals, mode in done:
        out_modes[r]["modes"][key] = mode
        print(f"[{r} / {key}] {evals:,} evaluations, {len(mode['designs'])} designs kept")
        for h in mode["highlights"]:
            d = mode["designs"][h["index"]]
            print(
                f"  {h['label']:36s} {d['archetype']:28s} {d['nodes']:>3} × {d['node_mw']:.1f} MW  "
                f"{d['train_days']:6.1f} days  {d['cost_busd']:6.1f} B USD  margin {d['margin']:.2f} ({d['closest_limit']})"
            )
    wl = next(w for w in cat["models"] if w["id"] == base["workload"])
    default = cat["rules"]["readiness"]["default"]
    out = {
        "$comment": "Generated by `orbitalsim optimise`. Each design = base scenario + patch. One study per readiness mode "
        "(parts allowed, catalog.rules.readiness) and verdict mode (heritage = flight-experience markers block too).",
        **stamp(cat),
        "base_preset": base["id"],
        "workload": {"id": wl["id"], "name": wl["name"]},
        "budget_busd": base["budget_usd"] / 1e9,
        "deploy_years": base["deploy_years"],
        "algorithm": {
            "name": "NSGA-II (pymoo)",
            "pop_size": args.pop,
            "generations": args.gens,
            "seeds": list(seeds),
            "readiness": readiness,
        },
        "objectives": ["total cost (B USD, min)", "training time (days, min)", "physical margin: worst scaling-wall ratio (min)"],
        "default_readiness": default if default in out_modes else readiness[0],
        "readiness": out_modes,
    }
    add_robust(out, cat, presets)
    _print_robust(out)
    path = Path(args.out) if args.out else data_dir() / f"pareto_{wl['id']}.json"
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"wrote {path} ({path.stat().st_size / 1024:.0f} KB)")


MC_UNITS = {
    "train_days": ("training days", 1, 0),
    "cost_usd": ("total cost, $B", 1e9, 2),
    "node_kw": ("node power, MW", 1e3, 2),
    "radiation_waste": ("radiation waste, %", 0.01, 1),
}


def print_montecarlo(sc: dict, s: dict) -> None:
    within = f" and within {s['deadline']:g} days" if s["deadline"] is not None else ""
    print(f"\n{sc.get('name', 'scenario')}: {s['n']} draws, seed {s['seed']}, verdict {s['mode']}")
    print(f"Success under these assumptions (feasible{within}): {s['success'] * 100:.0f} %")
    if s["blockedBy"]:
        print("Blocked by: " + ", ".join(f"{b['id']} {b['share'] * 100:.0f} %" for b in s["blockedBy"][:4]))
    head = "".join(f"{'P' + str(round(p * 100)):>9s}" for p in PROBS)
    print(f"\n  {'output':24s}{head}   top drivers (Spearman)")
    for k in OUTPUTS:
        label, div, dig = MC_UNITS[k]
        qs = "".join(f"{('—' if q is None else f'{q / div:,.{dig}f}'):>9s}" for q in s["quantiles"][k])
        dr = ", ".join(f"{d['id']} {d['rho']:+.2f}" for d in s["drivers"][k][:3])
        print(f"  {label:24s}{qs}   {dr}")
    print("  — : the run cannot happen in those draws (no finite training time).")


def _print_robust(front: dict) -> None:
    for r, rd in front["readiness"].items():
        for mode, st in rd["modes"].items():
            rb = st["robust"]
            print(f"[{r} / {mode}] robust picks, {rb['n']} draws, seed {rb['seed']}, threshold {rb['threshold']:.0%}")
            for p in rb["picks"]:
                c, b = p["central"], p["robust"]
                cd = st["designs"][c["index"]]
                line = f"  <= {p['days']:>3} d  central {cd['nodes']} x {cd['node_mw']:.1f} MW {cd['cost_busd']:.1f} B"
                line += f", success {c['success']:.0%}"
                if b:
                    bd = (st["designs"] + rb["variants"])[b["index"]]
                    line += f"  | robust {bd['nodes']} x {bd['node_mw']:.1f} MW {bd['cost_busd']:.1f} B, success {b['success']:.0%}"
                else:
                    line += f"  | no robust pick (best {p['why_none']['best_success']:.0%})"
                print(line)


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="orbitalsim", description=__doc__)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("presets", help="list preset scenarios")
    for name in ("evaluate", "walls", "explore", "czml"):
        p = sub.add_parser(name)
        p.add_argument("scenario", help="preset id or path to a scenario JSON")
        p.add_argument("--json", action="store_true", help="machine-readable output")
    mc = sub.add_parser("montecarlo", help="draws of the uncertain assumptions (MODEL.md §24)")
    mc.add_argument("scenario", help="preset id or path to a scenario JSON")
    mc.add_argument("--n", type=int, default=500, help="number of draws")
    mc.add_argument("--seed", type=int, default=1, help="seed of the draws (same seed, same draws as the site)")
    mc.add_argument("--mode", choices=["beyond_heritage", "heritage"], default="beyond_heritage", help="verdict mode")
    mc.add_argument("--deadline", type=float, default=None, help="days the run must finish in to count as a success")
    mc.add_argument("--json", default=None, help="write every draw and the summary to this file")
    sub.add_parser("reference", help="regenerate data/reference_results.json")
    sub.add_parser("version", help="catalogue version and fingerprint, engine version")
    rb = sub.add_parser("robust", help="robust picks of a published front under the Monte-Carlo draws (MODEL.md §25)")
    rb.add_argument("--front", default=None, help="front JSON (default: data/pareto_frontier.json)")
    o = sub.add_parser("optimise", help="NSGA-II search of whole constellations (needs the 'optim' extra)")
    o.add_argument("--base", default="hybrid_diloco", help="preset supplying the workload, budget and fixed fields")
    o.add_argument("--pop", type=int, default=200)
    o.add_argument("--gens", type=int, default=300)
    o.add_argument("--seeds", type=int, default=3)
    o.add_argument(
        "--tech",
        choices=["flown", "announced", "prospective", "current", "near_term"],
        default=None,
        help="one readiness mode (default: flown and announced; current = announced, near_term = prospective)",
    )
    o.add_argument("--points", type=int, default=120, help="designs kept per study in the JSON")
    o.add_argument("--jobs", type=int, default=1, help="studies run in parallel processes")
    o.add_argument("--out", default=None, help="JSON output (default: data/pareto_<workload>.json)")
    args = ap.parse_args(argv)

    cat = load_catalog()
    presets = load_presets()

    if args.cmd == "presets":
        for p in presets:
            print(f"{p['id']:22s} {p['name']}")
        return
    if args.cmd == "version":
        s = stamp(cat)
        print(f"catalogue {s['catalog_version']} ({s['catalog_fingerprint']}), orbitalsim {s['engine_version']}")
        return
    if args.cmd == "reference":
        out = data_dir() / "reference_results.json"
        out.write_text(dumps(reference_results(presets, cat)) + "\n", encoding="utf-8")
        print(f"wrote {out}")
        return

    if args.cmd == "optimise":
        _optimise(args, cat, presets)
        return
    if args.cmd == "robust":
        path = Path(args.front) if args.front else data_dir() / "pareto_frontier.json"
        front = json.loads(path.read_text(encoding="utf-8"))
        add_robust(front, cat, presets)
        _print_robust(front)
        path.write_text(json.dumps(front, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        print(f"wrote {path} ({path.stat().st_size / 1024:.0f} KB)")
        return

    sc = _scenario(args.scenario, presets)
    if args.cmd == "evaluate":
        res = evaluate_scenario(sc, cat)
        print(dumps(res)) if args.json else print_report(sc, res)
    elif args.cmd == "walls":
        walls = scaling_walls(sc, cat)
        if args.json:
            print(dumps(walls))
            return
        unit = "cells" if sc["node"]["type"] == "station" else "GPUs"
        print(f"\nGrowing {sc.get('name', 'scenario')} until each limit binds:")
        for w in walls:
            if w["max_size"] is None:
                print(f"  never in range          {w['label']}")
            else:
                tag = "  (indicative: soft limit, does not block)" if w["soft"] else ""
                print(f"  {w['max_size']:>7,} {unit:5s} {_fmt(w['max_power_kw'] / 1000, ' MW', 2):>10s}  {w['label']}{tag}")
    elif args.cmd == "explore":
        rows = explore(sc, cat)
        front = pareto(rows)
        if args.json:
            print(dumps({"rows": rows, "pareto": front}))
            return
        print(f"{len(rows)} designs, {sum(r['feasible'] for r in rows)} feasible. Pareto front (power vs cost/kW):")
        for r in front:
            print(
                f"  {r['power_kw']:7.0f} kW  {r['usd_per_kw'] / 1e3:6.0f} kUSD/kW  {r['kg_per_kw']:5.1f} kg/kW  "
                f"{r['satellite.solar']:13s} wings={r['satellite.solar_wings']} T={r['satellite.radiator_temp_k']} "
                f"{r['satellite.launcher']}  first limit: {r['first_limit']}"
            )
    elif args.cmd == "montecarlo":
        res = monte_carlo(sc, cat, n=args.n, seed=args.seed, mode=args.mode, deadline=args.deadline)
        if args.json:
            Path(args.json).write_text(dumps({**stamp(cat), **res}) + "\n", encoding="utf-8")
        print_montecarlo(sc, res["summary"])
    elif args.cmd == "czml":
        print(json.dumps(to_czml(sc, cat)))


if __name__ == "__main__":
    main()
