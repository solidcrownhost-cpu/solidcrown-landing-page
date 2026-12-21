#!/usr/bin/env bash
# Read-only check that production serves a release byte for byte and that critical routes work.
#   ./scripts/verify.sh                 latest release
#   ./scripts/verify.sh <tag>           a specific release
#   ./scripts/verify.sh path/to/x.manifest.json
# Exit codes: 0 ok, 1 differences found, 2 cannot run.
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/_common.sh
arg="${1:-}"
if [ -f "$arg" ]; then manifest="$arg"; else
  need_gh
  tag="${arg:-$(gh release list -R "$REPO" --limit 1 --json tagName --jq '.[0].tagName')}"
  [ -n "$tag" ] || die "no release found" 2
  dir="$(mktemp -d)"; trap 'rm -rf "$dir"' EXIT
  gh release download "$tag" -R "$REPO" --pattern '*.manifest.json' --dir "$dir"
  manifest="$(ls "$dir"/*.manifest.json)"
  echo "release: $tag"
fi
node tools/deploy/verify.mjs "$manifest" "$SITE/"
