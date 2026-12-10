"""orbitalsim: budgets and physical limits of AI datacenters in orbit.

The numbers live in ``data/catalog.json`` at the repository root and are shared
with the web app (``web/src/engine``). Both engines implement the same model,
described in ``docs/MODEL.md``, and are cross-checked by the test suites.
"""

from .catalog import load_catalog, load_presets
from .satellite import evaluate_satellite
from .scenario import evaluate_scenario, scaling_walls

__all__ = ["load_catalog", "load_presets", "evaluate_satellite", "evaluate_scenario", "scaling_walls"]
__version__ = "0.1.0"
