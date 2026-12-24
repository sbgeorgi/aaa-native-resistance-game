#!/usr/bin/env bash
# Builds the live page (GitHub Pages) from a commit. Nothing is committed or pushed.
# usage: bash tools/pages/build.sh [ref]
# The result goes to a checkout of gh-pages: SITE, or .scratch/pages/www/<repo>. Its folders a/ and b/ (old versions) stay.
# See it as it will be online: python -m http.server 8080 -d .scratch/pages/www
set -euo pipefail
export MSYS_NO_PATHCONV=1
BASE=/aaa-native-resistance-game
ROOT=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
OUT=$ROOT/.scratch/pages; SITE=${SITE:-$OUT/www$BASE}
[ -e "$SITE/.git" ] || git -C "$ROOT" worktree add "$SITE" gh-pages
[ "$(git -C "$SITE" branch --show-current)" = gh-pages ] || { echo "$SITE is not on gh-pages"; exit 1; }

# inside the repository, so that it finds the repository's node_modules
D=$OUT/play
mkdir -p "$D"; find "$D" -mindepth 1 -maxdepth 1 -exec rm -rf {} +
git -C "$ROOT" archive "${1:-HEAD}" | tar -x -C "$D"
rm -rf "$D/src/app/api" "$D/src/app/tide-host"   # server-only: the optional POST routes and the test harness
echo "export default { output: 'export', basePath: '$BASE', images: { unoptimized: true }, trailingSlash: true }" > "$D/next.config.ts"
(cd "$D" && NEXT_TELEMETRY_DISABLED=1 node "$ROOT/node_modules/next/dist/bin/next" build --webpack)
# on Windows next writes lab/__next.lab/__PAGE__.txt, and the page asks for lab/__next.lab.__PAGE__.txt
(cd "$D/out" && for f in */__next.*/__PAGE__.txt; do [ -e "$f" ] && mv "$f" "${f%/__PAGE__.txt}.__PAGE__.txt"; done; true)
python -I "$ROOT/tools/pages/prefix.py" "$D/out" "$D/public" "$BASE"

find "$SITE" -mindepth 1 -maxdepth 1 ! -name .git ! -name a ! -name b -exec rm -rf {} +
cp -r "$D/out/." "$SITE/"; touch "$SITE/.nojekyll"
echo "built $(git -C "$ROOT" rev-parse --short "${1:-HEAD}") into $SITE"
