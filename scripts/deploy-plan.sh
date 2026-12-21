#!/usr/bin/env bash
# What would the next deployment change? Read-only, no credentials, nothing is uploaded.
#   ./scripts/deploy-plan.sh          working tree vs the last release (+ drift check over HTTP)
#   ./scripts/deploy-plan.sh --quick  skip the HTTP drift check
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/_common.sh
need_gh
dir="$(mktemp -d)"; trap 'rm -rf "$dir"' EXIT
tag="$(gh release list -R "$REPO" --limit 1 --json tagName --jq '.[0].tagName // empty')"
if [ -n "$tag" ]; then
  gh release download "$tag" -R "$REPO" --pattern '*.manifest.json' --dir "$dir"
  prev=(--previous "$(ls "$dir"/*.manifest.json)")
else
  warn "no previous release: cleanup would be disabled"; prev=()
fi
live=(--live); [ "${1:-}" = "--quick" ] && live=()
node tools/deploy/plan.mjs "${prev[@]}" "${live[@]}"
echo
echo "Note: the real deployment also compares .htaccess and every managed file on the server (over SFTP, in CI)."
