# Shared helpers for the scripts in this folder (sourced, not executed).
REPO="solidcrownhost-cpu/solidcrown-landing-page"
ACCOUNT="solidcrownhost-cpu"
SITE="https://solidcrown.online"
WORKFLOW="ci-cd.yml"
OPS_WORKFLOW="ops.yml"

if [ -t 1 ]; then B=$'\033[1m'; R=$'\033[31m'; G=$'\033[32m'; Y=$'\033[33m'; N=$'\033[0m'; else B=; R=; G=; Y=; N=; fi
step() { printf '\n%s==> %s%s\n' "$B" "$*" "$N"; }
ok() { printf '%s✔%s %s\n' "$G" "$N" "$*"; }
warn() { printf '%s!%s %s\n' "$Y" "$N" "$*" >&2; }
die() { printf '%s✖ %s%s\n' "$R" "$*" "$N" >&2; exit "${2:-1}"; }

need_gh() {
  command -v gh >/dev/null || die "GitHub CLI (gh) is not installed" 2
  local active
  active="$(gh api user --jq .login 2>/dev/null || true)"
  [ "$active" = "$ACCOUNT" ] || die "gh is signed in as '${active:-nobody}'. Run: gh auth switch -u $ACCOUNT" 2
}
repo_root() { cd "$(dirname "${BASH_SOURCE[1]:-$0}")/.." && pwd; }

# Follow a workflow run to the end; prints job results. Returns the run's exit status.
watch_run() {
  local run="$1" status=0
  echo "https://github.com/$REPO/actions/runs/$run"
  gh run watch "$run" -R "$REPO" --interval 10 --exit-status >/dev/null || status=$?
  gh run view "$run" -R "$REPO" --json jobs \
    --jq '.jobs[] | "  \(if .conclusion == "success" then "✔" elif .conclusion == "skipped" then "–" else "✖" end) \(.name): \(.conclusion // .status)"'
  if [ "$status" -ne 0 ]; then
    echo; echo "Failed steps:"
    gh run view "$run" -R "$REPO" --log-failed 2>/dev/null | tail -n 25 | cut -c1-220 || true
  fi
  return "$status"
}

# Latest run of a workflow created after a timestamp.
find_run() {
  local wf="$1" since="$2" id=""
  for _ in $(seq 1 30); do
    id="$(gh run list -R "$REPO" --workflow "$wf" --limit 5 --json databaseId,createdAt --jq "[.[] | select(.createdAt >= \"$since\")] | last | .databaseId // empty" 2>/dev/null || true)"
    [ -n "$id" ] && { echo "$id"; return 0; }
    sleep 3
  done
  return 1
}
