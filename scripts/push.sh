#!/usr/bin/env bash
# Check, commit and publish website changes. A push to main deploys automatically after CI.
#
#   ./scripts/push.sh "Update website"
#
# 1. refresh CSS/JS cache hashes, regenerate the Arabic pages
# 2. lint, formatting, stamps, translations (npm run check)
# 3. browser QA against a local server on :8765 (npm test)
# 4. commit everything that changed, refuse forbidden or secret-looking files
# 5. push to main, follow the GitHub Actions run, report CI, deployment and live verification
set -euo pipefail
cd "$(dirname "$0")/.."

msg="${1:-}"
[ -n "$msg" ] || { echo 'usage: ./scripts/push.sh "Commit message"' >&2; exit 2; }
REPO="solidcrownhost-cpu/solidcrown-landing-page"
ACCOUNT="solidcrownhost-cpu"
SITE="https://solidcrown.online"
step() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
die() { printf '\033[31m✖ %b\033[0m\n' "$*" >&2; exit 1; }

step "Preflight"
[ "$(git branch --show-current)" = "main" ] || die "switch to main first (git switch main)"
command -v gh >/dev/null || die "GitHub CLI (gh) is not installed"
active="$(gh api user --jq .login 2>/dev/null || true)"
[ "$active" = "$ACCOUNT" ] || die "gh is signed in as '${active:-nobody}'. Run: gh auth switch -u $ACCOUNT"
git fetch -q origin main 2>/dev/null || true
if git rev-parse -q --verify origin/main >/dev/null; then
  [ "$(git rev-list --count HEAD..origin/main)" = 0 ] || die "origin/main has newer commits. Run: git pull --rebase origin main"
fi
echo "✔ branch main, gh account $ACCOUNT"

step "Refresh cache hashes and Arabic pages"
npm run --silent stamp
npm run --silent i18n

step "Quality checks (stamps, translations, ESLint, Prettier)"
npm run --silent check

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
  [ -z "$forbidden" ] || { git reset -q; die "refusing to commit:\n$forbidden"; }
  if git diff --cached -U0 | grep -qE 'BEGIN [A-Z ]*PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}'; then
    git reset -q; die "staged changes look like they contain a secret; nothing was committed"
  fi
  git --no-pager diff --cached --stat | tail -n 15
  git commit -q -m "$msg"
fi
sha="$(git rev-parse HEAD)"
echo "✔ commit ${sha:0:7}"

step "Push to main"
git push -u origin main

step "GitHub Actions"
run=""
for _ in $(seq 1 30); do
  run="$(gh run list -R "$REPO" --commit "$sha" --event push --workflow ci-cd.yml --json databaseId --jq '.[0].databaseId' 2>/dev/null || true)"
  [ -n "$run" ] && break
  sleep 3
done
[ -n "$run" ] || die "no workflow run found for ${sha:0:7}: https://github.com/$REPO/actions"
echo "https://github.com/$REPO/actions/runs/$run"
status=0
gh run watch "$run" -R "$REPO" --interval 10 --exit-status >/dev/null || status=$?

step "Result"
gh run view "$run" -R "$REPO" --json jobs \
  --jq '.jobs[] | "  \(if .conclusion == "success" then "✔" elif .conclusion == "skipped" then "–" else "✖" end) \(.name): \(.conclusion // .status)"'
live="$(curl -fsS "$SITE/build.json?check=$(date +%s)" 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);console.log((j.commit||"?")+" "+j.release)}catch{console.log("? unreadable")}})' || echo "? unreachable")"
echo "  live build.json: ${live#* } (commit ${live:0:7})"
if [ "$status" -ne 0 ]; then die "workflow failed: https://github.com/$REPO/actions/runs/$run"; fi
[ "${live%% *}" = "$sha" ] && echo "✔ $SITE is serving ${sha:0:7} (verified by CI)" ||
  echo "! live build.json is not ${sha:0:7} yet (a newer push may be deploying)"
