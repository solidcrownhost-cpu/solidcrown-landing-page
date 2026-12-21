#!/usr/bin/env bash
# Where do things stand? Local branch, GitHub runs, what production serves, latest releases.
#   ./scripts/status.sh            exit 0 = production serves the commit at the tip of origin/main
#                                  exit 1 = production differs or a deployment is running/failed
#                                  exit 2 = cannot check (gh, network)
set -uo pipefail
cd "$(dirname "$0")/.."
. scripts/_common.sh
need_gh

step "Local repository"
branch="$(git branch --show-current)"
git fetch -q origin 2>/dev/null || warn "could not fetch origin"
head="$(git rev-parse --short HEAD)"
echo "  branch $branch @ $head"
if git rev-parse -q --verify origin/main >/dev/null; then
  echo "  origin/main @ $(git rev-parse --short origin/main) (ahead $(git rev-list --count origin/main..HEAD), behind $(git rev-list --count HEAD..origin/main))"
fi
n="$(git status --porcelain | wc -l)"
[ "$n" = 0 ] && ok "working tree clean" || warn "$n uncommitted change(s)"

step "GitHub Actions (last 5 runs)"
gh run list -R "$REPO" --limit 5 --json databaseId,status,conclusion,headSha,event,displayTitle,workflowName \
  --jq '.[] | "  \(.databaseId)  \(.workflowName | .[0:22])  \(.headSha[0:7])  \(.status)/\(.conclusion // "-")  \(.displayTitle | .[0:50])"'
running="$(gh run list -R "$REPO" --status in_progress --json databaseId --jq length 2>/dev/null || echo 0)"
queued="$(gh run list -R "$REPO" --status queued --json databaseId --jq length 2>/dev/null || echo 0)"
[ "$((running + queued))" = 0 ] && ok "nothing running" || warn "$running running, $queued queued (production changes are serialized)"
open="$(gh issue list -R "$REPO" --state open --search '"Production deployment failed" in:title' --json number --jq 'length' 2>/dev/null || echo 0)"
[ "$open" = 0 ] || warn "$open open 'Production deployment failed' issue(s)"

step "Production ($SITE)"
live="$(curl -fsS --max-time 20 "$SITE/build.json?status=$(date +%s)" 2>/dev/null || true)"
if [ -z "$live" ]; then die "cannot read $SITE/build.json" 2; fi
rel="$(printf '%s' "$live" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);console.log((j.release||"?")+" "+(j.commit||"-"))}catch{console.log("? -")}})')"
echo "  release ${rel% *}"
echo "  commit  ${rel#* }"
tip="$(git rev-parse origin/main 2>/dev/null || true)"
code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$SITE/")"
[ "$code" = 200 ] && ok "home page answers 200" || warn "home page answers $code"
if [ -n "$tip" ] && [ "${rel#* }" = "$tip" ]; then ok "production serves the tip of origin/main (${tip:0:7})"; exit 0; fi
warn "production does not serve the tip of origin/main (${tip:0:7})"

step "Latest releases (rollback targets)"
gh release list -R "$REPO" --limit 5 | cut -c1-110
exit 1
