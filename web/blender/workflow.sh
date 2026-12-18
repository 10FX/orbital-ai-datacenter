#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
action=$1
shift
if [[ $action == setup ]]; then
  uv venv --allow-existing --python 3.13 blender/.venv313
  exec uv pip install --python blender/.venv313/bin/python bpy==5.2.6
fi
if [[ $# == 0 ]]; then
  echo "Specify part names or -- all" >&2
  exit 1
fi
python=blender/.venv313/bin/python
if [[ $# == 1 && $1 == all ]]; then
  names=$("$python" -c 'import sys; sys.path.insert(0,"blender"); from build_parts import PARTS; print(*PARTS)')
  read -ra parts <<< "$names"
  set -- "${parts[@]}"
fi
for name in "$@"; do
  [[ $name =~ ^[a-z][a-z0-9]*$ ]] || exit 1
  grep -Fq "\"${name}\"" src/components/hardware/partNames.ts || { echo "Unknown part: $name"; exit 1; }
done
if [[ $action == build ]]; then
  BLEND_TEMPLATES=1 "$python" blender/build_parts.py "$@"
  MODEL_STAGE=blender/stage node blender/compress.mjs "$@"
fi
STAGED_PARTS=$(IFS=,; echo "$*") npm run 3d:check
if [[ $action == apply ]]; then
  for name in "$@"; do
    cp blender/stage/"$name".lod{0,1}.glb public/models/
  done
fi
