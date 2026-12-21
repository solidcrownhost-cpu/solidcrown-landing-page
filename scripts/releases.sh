#!/usr/bin/env bash
# Releases that were deployed (public website files only: ZIP, manifest, SHA-256).
#   ./scripts/releases.sh                 list the latest 15
#   ./scripts/releases.sh show <tag>      details and file counts
#   ./scripts/releases.sh download <tag> [dir]   download and verify the checksum
#   ./scripts/releases.sh previous        tag of the release before the current one
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/_common.sh
need_gh
cmd="${1:-list}"
case "$cmd" in
  list) gh release list -R "$REPO" --limit 15 ;;
  previous) gh release list -R "$REPO" --limit 2 --json tagName --jq '.[1].tagName // empty' ;;
  show)
    tag="${2:?usage: releases.sh show <tag>}"
    gh release view "$tag" -R "$REPO" --json tagName,publishedAt,targetCommitish,assets --jq '"tag: \(.tagName)\npublished: \(.publishedAt)\ncommit: \(.targetCommitish)\nassets: \(.assets | map(.name) | join(", "))"'
    ;;
  download)
    tag="${2:?usage: releases.sh download <tag> [dir]}"
    dir="${3:-deploy/releases/$tag}"
    mkdir -p "$dir"
    gh release download "$tag" -R "$REPO" --dir "$dir" --clobber
    (cd "$dir" && sha256sum -c ./*.sha256)
    ok "downloaded and verified in $dir"
    ;;
  *) die "unknown command '$cmd' (list | show | download | previous)" 2 ;;
esac
