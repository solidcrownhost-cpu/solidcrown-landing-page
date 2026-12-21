#!/usr/bin/env bash
# Take a private backup of every managed production file, stored on the server outside the web root
# (never in Git, Actions artifacts or Releases). Runs through the "Production operations" workflow.
#   ./scripts/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/_common.sh
need_gh
since="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
gh workflow run "$OPS_WORKFLOW" -R "$REPO" --ref main -f action=backup
step "Waiting for the backup to start"
run="$(find_run "$OPS_WORKFLOW" "$since")" || die "the run did not start" 1
watch_run "$run" && ok "backup stored in the server's private state directory (see the run log for its id)"
