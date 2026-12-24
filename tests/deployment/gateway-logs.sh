#!/usr/bin/env bash
set -euo pipefail

# Exercise both listeners against a disposable stack without a real share link.
marker="synthetic-share-$RANDOM-$RANDOM"
for port in 8080 8081; do
  curl -q --noproxy '*' --max-time 10 -sS -o /dev/null \
    -e "http://127.0.0.1:$port/share/$marker" \
    "http://127.0.0.1:$port/api/v1/share/$marker/DESIGN.md"
done
logs=$(docker compose -f compose.yml -f compose.vps.yml logs --no-color gateway)
[[ "$logs" == *"port=8080 method=GET status="* ]]
[[ "$logs" == *"port=8081 method=GET status="* ]]
if [[ "$logs" == *"$marker"* ]]; then
  echo "The gateway logged a share token." >&2
  exit 1
fi
