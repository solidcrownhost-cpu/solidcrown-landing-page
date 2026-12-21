#!/usr/bin/env bash
# Roll production back to an earlier release through the "Production operations" workflow.
# It uses the same environment, concurrency group and server-side lock as normal deployments, and the same
# engine: drift check, private backup of what is replaced, cleanup of files the newer release added,
# verification and automatic restore if the rollback itself fails.
#
#   ./scripts/rollback.sh                 roll back to the release before the current one
#   ./scripts/rollback.sh <release-tag>   roll back to a specific release (see ./scripts/releases.sh)
#   ./scripts/rollback.sh --accept-drift  also overwrite files changed outside the pipeline (backed up first)
#   ./scripts/rollback.sh recover         finish/undo an interrupted deployment from the server journal
#   ./scripts/rollback.sh --yes           do not ask for confirmation
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/_common.sh
need_gh

action=rollback; tag=""; drift=false; yes=false
for a in "$@"; do
  case "$a" in
    recover) action=recover ;;
    --accept-drift) drift=true ;;
    --yes|-y) yes=true ;;
    -*) die "unknown option $a" 2 ;;
    *) tag="$a" ;;
  esac
done
current="$(gh release list -R "$REPO" --limit 1 --json tagName --jq '.[0].tagName // empty')"
if [ "$action" = rollback ]; then
  target="${tag:-$(gh release list -R "$REPO" --limit 2 --json tagName --jq '.[1].tagName // empty')}"
  [ -n "$target" ] || die "there is no earlier release" 2
  echo "Current release : ${current:-?}"
  echo "Roll back to    : $target"
else echo "Recover an interrupted deployment (restore from the server journal and private backup)"; fi
if [ "$yes" != true ]; then
  read -r -p "Continue? [y/N] " ans
  [ "$ans" = y ] || [ "$ans" = Y ] || die "cancelled" 2
fi

since="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
args=(-f "action=$action" -f "accept_drift=$drift")
[ "$action" = rollback ] && [ -n "$tag" ] && args+=(-f "release=$tag")
gh workflow run "$OPS_WORKFLOW" -R "$REPO" --ref main "${args[@]}"
step "Waiting for the operation to start"
run="$(find_run "$OPS_WORKFLOW" "$since")" || die "the run did not start; check https://github.com/$REPO/actions" 1
watch_run "$run" && ok "done: $(curl -fsS "$SITE/build.json?rb=$(date +%s)" | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).release')" || die "the operation failed (see above). Exit codes: 50/60 restored, 70 CRITICAL" 1
