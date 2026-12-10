# orbitalsim

Python engine of the Orbital AI Datacenter simulator. See the repository README.

```bash
uv sync --extra dev --extra optim
uv run orbitalsim presets
uv run orbitalsim evaluate ref_100kw
uv run orbitalsim walls ref_100kw
uv run orbitalsim optimise     # NSGA-II constellation search, writes data/pareto_frontier_10t_moe.json
uv run pytest
```
