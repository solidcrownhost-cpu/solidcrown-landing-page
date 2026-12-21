#!/usr/bin/env bash
# Upload one tested release to production over SFTP (no remote shell needed, nothing is deleted).
#
#   tools/deploy-sftp.sh <staging-dir> <manifest.json> [--dry-run]
#
# <staging-dir> holds the unpacked release ZIP. Every file is checked against the manifest
# (SHA-256, allowlisted path, no extra files) before anything is sent. Upload order:
# assets/ → css/ → js/ → other root files → ar/*.html → *.html → build.json (last).
#
# Connection settings come from the environment (GitHub Environment secrets in CI):
#   SFTP_HOST SFTP_PORT SFTP_USERNAME SFTP_REMOTE_PATH
#   SFTP_KEY_FILE         private key file (mode 600)
#   SFTP_KNOWN_HOSTS_FILE known_hosts file (strict host key checking)
set -euo pipefail

stage="${1:?staging dir}"
manifest="${2:?manifest.json}"
dry="${3:-}"

# 1. The staged files must be exactly the manifest, byte for byte, and allowlisted.
node - "$stage" "$manifest" <<'EOF'
const { createHash } = require("node:crypto");
const { readFileSync, readdirSync, statSync } = require("node:fs");
const { join, relative } = require("node:path");
const [stage, manifestPath] = process.argv.slice(2);
const { files } = JSON.parse(readFileSync(manifestPath, "utf8"));
const ALLOW =
  /^(?:[a-z0-9-]+\.html|ar\/[a-z0-9-]+\.html|(?:css|js)\/[a-z0-9.-]+\.(?:css|js)|assets\/[A-Za-z0-9._/-]+|favicon\.ico|robots\.txt|sitemap\.xml|site\.webmanifest|\.htaccess|build\.json)$/;
const walk = (d) =>
  readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const staged = walk(stage).map((f) => relative(stage, f)).sort();
const listed = Object.keys(files).sort();
const problems = [];
for (const f of staged) if (!(f in files)) problems.push("not in manifest: " + f);
for (const f of listed) {
  if (!ALLOW.test(f) || f.includes("..")) problems.push("not allowlisted: " + f);
  else if (!staged.includes(f)) problems.push("missing: " + f);
  else if (createHash("sha256").update(readFileSync(join(stage, f))).digest("hex") !== files[f])
    problems.push("hash mismatch: " + f);
}
if (problems.length) {
  console.error("✖ Release check failed:\n  " + problems.join("\n  "));
  process.exit(1);
}
console.log(`✔ ${listed.length} files match the manifest and the allowlist`);
EOF

# 2. Build the SFTP batch: directories first, then files in a safe order.
batch="$(mktemp)"
trap 'rm -f "$batch"' EXIT
mapfile -t all < <(cd "$stage" && find . -type f | sed 's|^\./||' | LC_ALL=C sort)
ordered=()
add() { for f in "${all[@]}"; do [[ $f =~ $1 ]] && ordered+=("$f"); done; return 0; }
add '^assets/'
add '^css/'
add '^js/'
add '^(favicon\.ico|robots\.txt|sitemap\.xml|site\.webmanifest|\.htaccess)$'
add '^ar/.*\.html$'
add '^[^/]+\.html$'
add '^build\.json$'
if [ "${#ordered[@]}" -ne "${#all[@]}" ]; then
  echo "✖ upload order does not cover every file (${#ordered[@]} of ${#all[@]})" >&2
  exit 1
fi

{
  echo "lcd \"$stage\""
  echo "cd \"${SFTP_REMOTE_PATH:-REMOTE_PATH}\""
  # "-" = ignore the error when the directory already exists. Nothing is ever removed.
  for d in $(printf '%s\n' "${ordered[@]}" | grep / | sed 's|/[^/]*$||' | awk -F/ '{p=""; for (i=1;i<=NF;i++){p=p (i>1?"/":"") $i; print p}}' | awk '!seen[$0]++'); do
    echo "-mkdir \"$d\""
  done
  for f in "${ordered[@]}"; do echo "put \"$f\" \"$f\""; done
} >"$batch"

echo "Upload plan: ${#ordered[@]} files ($(grep -c '^-mkdir' "$batch") directories ensured); build.json last."
if [ "$dry" = "--dry-run" ]; then
  sed 's|^cd .*|cd <remote path>|' "$batch"
  exit 0
fi

# 3. Upload with strict host key checking; the session aborts on the first failed put.
: "${SFTP_HOST:?}" "${SFTP_PORT:?}" "${SFTP_USERNAME:?}" "${SFTP_REMOTE_PATH:?}"
: "${SFTP_KEY_FILE:?}" "${SFTP_KNOWN_HOSTS_FILE:?}"
find "$stage" -type d -exec chmod 755 {} + && find "$stage" -type f -exec chmod 644 {} +
sftp -q -b "$batch" -P "$SFTP_PORT" -i "$SFTP_KEY_FILE" \
  -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
  -o UserKnownHostsFile="$SFTP_KNOWN_HOSTS_FILE" -o GlobalKnownHostsFile=/dev/null \
  -o ConnectTimeout=30 -o ServerAliveInterval=15 \
  "$SFTP_USERNAME@$SFTP_HOST" >/dev/null
echo "✔ Uploaded ${#ordered[@]} files"
