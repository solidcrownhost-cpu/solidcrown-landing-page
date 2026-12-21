#!/usr/bin/env bash
# Check, commit and publish website changes. A push to main deploys automatically after CI.
#
#   ./scripts/push.sh "Update website"
#   ./scripts/push.sh --pipeline "Change the deployment tooling"   (required when .github/, tools/deploy/ or scripts/ change)
#
# 1. refresh CSS/JS cache hashes, regenerate the Arabic pages
# 2. lint, formatting, stamps, translations, workflow security lint (npm run check, lint:workflows)
# 3. deployment safety tests when the deployment tooling changed (npm run test:deploy)
# 4. browser QA against a local server on :8765 (npm test)
# 5. commit everything that changed, refuse forbidden or secret-looking files
# 6. push to main, follow the GitHub Actions run, report CI, deployment, backup/rollback and live verification
# Exit codes: 0 deployed and verified · 1 a check or the pipeline failed · 2 usage/preflight
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/_common.sh

pipeline=false
if [ "${1:-}" = "--pipeline" ]; then pipeline=true; shift; fi
msg="${1:-}"
[ -n "$msg" ] || die 'usage: ./scripts/push.sh [--pipeline] "Commit message"' 2

step "Preflight"
[ "$(git branch --show-current)" = "main" ] || die "switch to main first (git switch main). Other branches run CI only: push them with plain git." 2
need_gh
git fetch -q origin main 2>/dev/null || true
if git rev-parse -q --verify origin/main >/dev/null; then
  [ "$(git rev-list --count HEAD..origin/main)" = 0 ] || die "origin/main has newer commits. Run: git pull --rebase origin main" 2
fi
ok "branch main, gh account $ACCOUNT"

step "Refresh cache hashes and Arabic pages"
npm run --silent stamp
npm run --silent i18n

step "Quality checks (stamps, translations, ESLint, Prettier, workflow security)"
npm run --silent check
npm run --silent lint:workflows

changed="$( (git diff --name-only HEAD; git ls-files --others --exclude-standard) | sort -u)"
touches_pipeline="$(printf '%s\n' "$changed" | grep -E '^(\.github/|tools/deploy/|tools/check-host-key\.sh|tools/release\.mjs|tools/verify-live\.mjs|scripts/|tests/deploy/)' || true)"
if [ -n "$touches_pipeline" ]; then
  [ "$pipeline" = true ] || die "this change touches the deployment pipeline:\n$touches_pipeline\nUse --pipeline if that is intended." 2
  step "Deployment safety tests"
  npm run --silent test:deploy
fi

step "Browser QA"
server=""
if ! curl -fsS -o /dev/null http://127.0.0.1:8765/ 2>/dev/null; then
  node tools/dev-server.mjs 8765 >/dev/null 2>&1 &
  server=$!
  trap '[ -n "$server" ] && kill "$server" 2>/dev/null || true' EXIT
  for _ in $(seq 1 30); do curl -fsS -o /dev/null http://127.0.0.1:8765/ && break; sleep 0.5; done
fi
npm test

step "Commit"
git add -A
if git diff --cached --quiet; then
  if git rev-parse -q --verify origin/main >/dev/null && [ "$(git rev-list --count origin/main..HEAD)" = 0 ]; then
    echo "Nothing to commit or push."; exit 0
  fi
  echo "No new changes; pushing existing commits."
else
  forbidden="$(git diff --cached --name-only --diff-filter=ACMR |
    grep -E '^(docs|design-source|reports|deploy|node_modules|\.lighthouseci|\.vscode)/|\.(zip|pdf|pem|key|env)$|(^|/)\.env|id_(rsa|ed25519)|known_hosts' || true)"
  [ -z "$forbidden" ] || { git reset -q; die "refusing to commit:\n$forbidden" 2; }
  if git diff --cached -U0 | grep -qE 'BEGIN [A-Z ]*PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}'; then
    git reset -q; die "staged changes look like they contain a secret; nothing was committed" 2
  fi
  git --no-pager diff --cached --stat | tail -n 15
  git commit -q -m "$msg"
fi
sha="$(git rev-parse HEAD)"
ok "commit ${sha:0:7}"

step "Push to main"
git push -u origin main

step "GitHub Actions"
run=""
for _ in $(seq 1 30); do
  run="$(gh run list -R "$REPO" --commit "$sha" --event push --workflow "$WORKFLOW" --json databaseId --jq '.[0].databaseId' 2>/dev/null || true)"
  [ -n "$run" ] && break
  sleep 3
done
[ -n "$run" ] || die "no workflow run found for ${sha:0:7}: https://github.com/$REPO/actions" 1
status=0
watch_run "$run" || status=$?

step "Result"
live="$(curl -fsS "$SITE/build.json?check=$(date +%s)" 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);console.log((j.commit||"?")+" "+j.release)}catch{console.log("? unreadable")}})' || echo "? unreachable")"
echo "  live: ${live#* } (commit ${live:0:7})"
echo "  summary (backup, drift, verification, rollback): https://github.com/$REPO/actions/runs/$run"
[ "$status" -eq 0 ] || die "the pipeline failed: https://github.com/$REPO/actions/runs/$run (if production was modified it has been restored; a CRITICAL message means run ./scripts/rollback.sh recover)"
if [ "${live%% *}" = "$sha" ]; then ok "$SITE is serving ${sha:0:7} (verified by CI)"
else warn "live build.json is not ${sha:0:7} yet (a newer push may be deploying, or this run skipped because main moved on)"; fi
