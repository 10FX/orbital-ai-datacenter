"""The docs quote the Python CLI and the design space: check them against the real thing.

README.md shows `orbitalsim walls` for two presets between `<!--g:walls_<id>-->` markers (written by
`npm run figures` from the TypeScript engine); docs/MODEL.md quotes the NSGA-II variable count.
"""

import json
import re
from pathlib import Path

import pytest

from orbitalsim import load_catalog
from orbitalsim.cli import main
from orbitalsim.constellation import design_space

ROOT = Path(__file__).resolve().parents[2]
README = (ROOT / "README.md").read_text(encoding="utf-8")
MODEL = (ROOT / "docs" / "MODEL.md").read_text(encoding="utf-8")
BLOCK = re.compile(r"<!--g:walls_(\w+)-->\n```\n\$ uv run orbitalsim walls (\w+)\n(.*?)\n```\n<!--/g-->", re.S)
WALLS = {m.group(1): m for m in BLOCK.finditer(README)}


def test_readme_shows_the_walls_of_two_presets():
    assert set(WALLS) == {"ref_100kw", "station_100mw"}


@pytest.mark.parametrize("preset", sorted(WALLS))
def test_readme_walls_output_is_what_the_cli_prints(preset, capsys):
    block = WALLS[preset]
    assert block.group(2) == preset
    main(["walls", preset])
    out = capsys.readouterr().out
    assert out.startswith("\n")
    assert block.group(3) == out.strip("\n"), "README.md is out of date: run `npm run figures` in web/"


def test_model_quotes_the_nsga_variable_count():
    count = re.search(r"<!--c:n_vars-->(\d+)<!--/c-->", MODEL)
    assert count, "docs/MODEL.md lost its n_vars marker"
    assert int(count.group(1)) == len(design_space("announced", load_catalog()))


def test_readme_diagram_counts_match_the_data():
    # The architecture diagram is a mermaid block, where markers cannot go: its counts are checked here.
    from orbitalsim import load_presets
    from orbitalsim.catalog import data_dir

    projects = json.loads((data_dir() / "projects.json").read_text(encoding="utf-8"))["projects"]
    assert re.search(r"presets\.json<br/>(\d+) scenarios", README).group(1) == str(len(load_presets()))
    assert re.search(r"projects\.json<br/>(\d+) known projects", README).group(1) == str(len(projects))
    assert re.search(r"pymoo, (\d+) variables", README).group(1) == str(len(design_space("announced", load_catalog())))


def test_docs_quote_data_files_that_exist():
    """A data file named in a guide must exist (engine/README.md once named a front that was renamed)."""
    for doc in ["README.md", "engine/README.md", "docs/GUIDE.md", "docs/MODEL.md"]:
        text = (ROOT / doc).read_text(encoding="utf-8")
        for name in sorted(set(re.findall(r"data/([a-z0-9_]+\.json)", text))):
            assert (ROOT / "data" / name).exists(), f"{doc} names data/{name}, which does not exist"
