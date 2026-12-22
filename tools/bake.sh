#!/usr/bin/env bash
# Grows the game's assets from Squirrel View (github.com/Zambrini/squirrel-view-opus-5-6). About a minute; no Blender needed.
# Needs git, ffmpeg and Python 3.11+. Everything lands in .bake/ (scratch) and assets/ (what the game loads). Neither is committed.
set -euo pipefail
cd "$(dirname "$0")/.."; ROOT=$PWD; W=$ROOT/.bake; B=$W/build; mkdir -p "$B/tex" "$B/geo"
[ -d "$W/squirrel-view" ] || git clone --depth 1 https://github.com/Zambrini/squirrel-view-opus-5-6 "$W/squirrel-view"
[ -d "$W/venv" ] || python3 -m venv "$W/venv"
PY=$W/venv/bin/python; "$PY" -m pip -q install numpy scipy numba opencv-python-headless scikit-image fast-simplification
export PYTHONDONTWRITEBYTECODE=1; cd "$W/squirrel-view/src"
"$PY" tex_bark.py "$B/tex"; "$PY" tex_leaf.py "$B/tex"
"$PY" geo_trees.py "$B/geo"
"$PY" geo_floor.py "$B/tex" "$B/geo" fern sorrel moss shroom acorn twigs crumbs
"$PY" geo_paw.py "$B/geo"
"$PY" "$ROOT/tools/bake.py" "$W/squirrel-view" "$B" "$ROOT/assets"
