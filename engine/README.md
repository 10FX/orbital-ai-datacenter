# orbitalsim

Python engine of the Orbital AI Datacenter simulator. See the repository README.

```bash
uv sync --extra dev --extra optim
uv run orbitalsim presets
uv run orbitalsim evaluate ref_100kw
uv run orbitalsim walls ref_100kw
uv run orbitalsim montecarlo station_100mw --n 500 --seed 1   # draws over the uncertain assumptions (docs/MODEL.md §24)
uv run orbitalsim optimise --out ../data/pareto_frontier.json   # NSGA-II search: flown and announced parts, both verdicts
uv run pytest
```
