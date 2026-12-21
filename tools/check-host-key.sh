#!/usr/bin/env bash
# Pinned SSH host key check before any upload.
#
#   tools/check-host-key.sh <known_hosts-file>
#
# Fails unless:
#   1. every key in <known_hosts-file> (the SFTP_KNOWN_HOSTS secret) has a pinned fingerprint,
#   2. the file contains the pinned ED25519 key, and
#   3. the server presents that same ED25519 key right now (fresh ssh-keyscan).
# Pinned fingerprints come from PINNED_HOST_FINGERPRINTS (space-separated SHA256:… values,
# the first one being the ED25519 key). Host names are never printed.
set -euo pipefail
kh="${1:?known_hosts file}"
: "${PINNED_HOST_FINGERPRINTS:?}" "${SFTP_HOST:?}" "${SFTP_PORT:?}"
read -r -a pins <<<"$PINNED_HOST_FINGERPRINTS"
ed25519="${pins[0]}"

mapfile -t secret_fps < <(ssh-keygen -lf "$kh" | awk '{print $2}')
[ "${#secret_fps[@]}" -gt 0 ] || { echo "✖ SFTP_KNOWN_HOSTS contains no keys" >&2; exit 1; }
for fp in "${secret_fps[@]}"; do
  [[ " ${pins[*]} " == *" $fp "* ]] || { echo "✖ SFTP_KNOWN_HOSTS has an unpinned key: $fp" >&2; exit 1; }
done
[[ " ${secret_fps[*]} " == *" $ed25519 "* ]] || { echo "✖ SFTP_KNOWN_HOSTS lacks the pinned ED25519 key" >&2; exit 1; }
ssh-keygen -F "[$SFTP_HOST]:$SFTP_PORT" -f "$kh" >/dev/null || ssh-keygen -F "$SFTP_HOST" -f "$kh" >/dev/null ||
  { echo "✖ SFTP_KNOWN_HOSTS has no entry for the configured host/port" >&2; exit 1; }

scan="$(mktemp)"
trap 'rm -f "$scan"' EXIT
for i in 1 2 3; do
  ssh-keyscan -T 15 -t ed25519 -p "$SFTP_PORT" "$SFTP_HOST" >"$scan" 2>/dev/null && [ -s "$scan" ] && break
  sleep $((i * 5))
done
live="$(ssh-keygen -lf "$scan" | awk '{print $2}')"
[ "$live" = "$ed25519" ] || { echo "✖ Server host key ($live) does not match the pinned ED25519 key" >&2; exit 1; }
echo "✔ Host key verified: $ed25519 (pinned, in SFTP_KNOWN_HOSTS, presented by the server)"
