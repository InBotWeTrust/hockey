#!/usr/bin/env bash
set -euo pipefail

: "${HEALTH_URL:?}"
smoke_dir="$(mktemp -d)"
trap 'rm -rf -- "$smoke_dir"' EXIT

fetch() {
  local url="$1" destination="$2" timeout_seconds="$3"
  for attempt in 1 2 3; do
    # Never carry partial bytes from a failed download into the next attempt.
    : > "$destination"
    if curl --fail --silent --show-error --location --compressed \
      --connect-timeout 10 --max-time "$timeout_seconds" \
      --output "$destination" "$url"; then
      return 0
    fi
    echo "Staging smoke download failed (attempt $attempt/3): $url" >&2
    if [[ "$attempt" != 3 ]]; then sleep 2; fi
  done
  return 1
}

fetch "$HEALTH_URL" "$smoke_dir/health.json" 10
grep -Eq '"ok"[[:space:]]*:[[:space:]]*true' "$smoke_dir/health.json"
echo 'Staging health smoke test passed'

app_url="${HEALTH_URL%/api/health}"
fetch "$app_url/" "$smoke_dir/index.html" 30
asset_path="$(sed -n 's/.*src="\([^"]*\/assets\/index-[^"]*\.js\)".*/\1/p' "$smoke_dir/index.html")"
if [[ -z "$asset_path" ]]; then
  echo 'Could not find staging web entry asset in index.html' >&2
  exit 1
fi
fetch "$app_url$asset_path" "$smoke_dir/entry.js" 60
grep -q 'Код доступа' "$smoke_dir/entry.js"
grep -q 'Тестовый вход' "$smoke_dir/entry.js"
echo "Staging frontend smoke test passed for $asset_path"
