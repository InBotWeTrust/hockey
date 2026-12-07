#!/usr/bin/env bash
set -euo pipefail

health_url="${HEALTH_URL:-https://ultimatehockey.ru/api/health}"
app_url="${health_url%/api/health}"

sleep 15
for attempt in 1 2 3 4 5; do
  if health="$(curl -fsSL --max-time 10 "$health_url")" && grep -q '"ok":true' <<< "$health"; then
    printf '%s\n' "$health"
    echo "Smoke test passed on attempt $attempt"
    break
  fi
  if [ "$attempt" = 5 ]; then
    echo 'Smoke test failed after 5 attempts' >&2
    exit 1
  fi
  echo "Attempt $attempt failed, retrying in 10s..."
  sleep 10
done

html="$(curl -fsSL --max-time 10 "$app_url/")"
asset_path="$(sed -n 's/.*src="\([^"]*\/assets\/index-[^"]*\.js\)".*/\1/p' <<< "$html")"
if [ -z "$asset_path" ]; then
  echo 'Could not find web entry asset in index.html' >&2
  exit 1
fi
js="$(curl -fsSL --max-time 15 "$app_url$asset_path")"
grep -q 'rel="manifest"' <<< "$html"
if grep -q 'telegram.org/js/telegram-web-app' <<< "$html"; then
  echo 'Telegram Mini App script must not block regular PWA startup' >&2
  exit 1
fi
grep -q 'Загрузка' <<< "$js"
grep -q 'DailyScreen-' <<< "$js"
echo "Frontend smoke test passed for $asset_path"
