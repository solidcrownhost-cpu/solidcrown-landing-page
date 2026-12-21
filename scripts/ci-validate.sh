#!/usr/bin/env bash
# Runs the whole validation suite exactly like the CI "Validate" job: the static checks and
# deployment safety tests run in parallel with the browser QA, then results are combined.
#
#   SC_TOOLS=<dir with playwright + axe-core node_modules> scripts/ci-validate.sh
#
# Environment (all optional):
#   VALIDATE_LOG_DIR   where logs go (default: a temporary directory)
#   GITHUB_OUTPUT      when set, writes `deploy_tests=` and `qa=` summaries for later jobs
#   QA_PORT            local server port for the browser QA (default 8765)
set -uo pipefail
cd "$(dirname "$0")/.."

LOGS="${VALIDATE_LOG_DIR:-$(mktemp -d)}"
PORT="${QA_PORT:-8765}"
mkdir -p "$LOGS"

static_suite() {
  local rc=0
  echo "== Pages are up to date (CSS/JS hashes, generated pages)"
  npm run --silent stamp && npm run --silent i18n
  if ! git diff --quiet -- '*.html'; then
    echo "::error::Committed pages are out of date. Run 'npm run stamp && npm run i18n' (scripts/push.sh does this) and commit."
    git --no-pager diff --stat -- '*.html'
    return 1
  fi
  echo "== Stamps, translations, ESLint, Prettier"
  npm run --silent check || rc=1
  echo "== Workflow security lint (pinned actions, permissions, secret scope)"
  npm run --silent lint:workflows || rc=1
  echo "== sshd for the real-OpenSSH tests"
  command -v /usr/sbin/sshd >/dev/null || sudo apt-get install -y --no-install-recommends openssh-server || rc=1
  echo "== Deployment safety tests (simulated SFTP and real OpenSSH on localhost)"
  npm run --silent test:deploy >"$LOGS/deploy-tests.log" 2>&1 || rc=1
  grep -E '^(✖|ℹ (tests|pass|fail))' "$LOGS/deploy-tests.log" || true
  echo "== Dependency audit (production dependencies must be clean)"
  npm audit --omit=dev --audit-level=high || rc=1
  echo "== Dependency audit (development tools, informational)"
  npm audit || true
  return $rc
}

browser_suite() {
  node tools/dev-server.mjs "$PORT" >"$LOGS/server.log" 2>&1 &
  local server=$!
  trap 'kill $server 2>/dev/null' RETURN
  for _ in $(seq 1 30); do curl -fsS -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 1; done
  npm test >"$LOGS/qa.log" 2>&1
  grep -E '^  FAIL|^TOTAL FAILURES' "$LOGS/qa.log" || true
  grep -q '^TOTAL FAILURES: 0' "$LOGS/qa.log"
}

static_suite >"$LOGS/static.log" 2>&1 &
static_pid=$!
browser_suite >"$LOGS/browser.log" 2>&1 &
browser_pid=$!

wait "$static_pid"; static_rc=$?
wait "$browser_pid"; browser_rc=$?

echo "::group::Static checks and deployment safety tests (exit $static_rc)"; cat "$LOGS/static.log"; echo "::endgroup::"
echo "::group::Browser QA (exit $browser_rc)"; cat "$LOGS/browser.log"; echo "::endgroup::"

pass="$(sed -n 's/^ℹ pass //p' "$LOGS/deploy-tests.log" 2>/dev/null | tail -1)"
fail="$(sed -n 's/^ℹ fail //p' "$LOGS/deploy-tests.log" 2>/dev/null | tail -1)"
qa_pass="$(grep -c '^  PASS' "$LOGS/qa.log" 2>/dev/null || true)"
qa_fail="$(grep -c '^  FAIL' "$LOGS/qa.log" 2>/dev/null || true)"
deploy_summary="${pass:-0} passed, ${fail:-?} failed"
qa_summary="${qa_pass:-0} passed, ${qa_fail:-0} failed"
# The deployment tests must have actually run (a crash before any test counts as a failure).
if [ "${fail:-1}" != "0" ] || [ "${pass:-0}" -le 0 ]; then static_rc=1; fi
echo "Deployment safety tests: $deploy_summary"
echo "Browser QA: $qa_summary"
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  { echo "deploy_tests=$deploy_summary"; echo "qa=$qa_summary"; } >>"$GITHUB_OUTPUT"
fi

if [ "$static_rc" -ne 0 ] || [ "$browser_rc" -ne 0 ]; then
  echo "✖ Validation failed (static/deploy: $static_rc, browser: $browser_rc)"
  exit 1
fi
echo "✔ Validation passed"
