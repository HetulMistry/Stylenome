#!/usr/bin/env bash
set -euo pipefail
umask 077
base="$HOME/stylenome"
release="$(cd "$(dirname "$0")/../.." && pwd -P)"
[[ "$release" == "$base"/releases/* && -s "$base/.env" ]]
grep -Eq '^POSTGRES_PASSWORD=[A-Za-z0-9_-]{24,}$' "$base/.env" || {
  echo 'Configure a URL-safe database password of at least 24 characters.' >&2
  exit 1
}
exec 9>"$base/deploy.lock"
flock -n 9
previous="$(readlink -f "$base/current" || true)"
stack() {
  local dir="$1"
  shift
  docker compose -p stylenome --env-file "$base/.env" -f "$dir/compose.yml" -f "$dir/compose.vps.yml" "$@"
}
activate() {
  stack "$1" up -d --build --wait --wait-timeout 240 &&
    curl -fsS --max-time 10 http://127.0.0.1:8080/ready >/dev/null &&
    curl -fsS --max-time 10 http://127.0.0.1:8080/ >/dev/null &&
    curl -fsS --max-time 10 http://127.0.0.1:8080/api/v1/auth/session >/dev/null
}
stack "$release" config --quiet
if ! activate "$release"; then
  stack "$release" ps || true
  if [[ -f "$previous/compose.vps.yml" && "$previous" != "$release" ]]; then
    echo 'Rebuilding previous application release. Database migrations are retained.' >&2
    activate "$previous" || echo 'Rollback failed. Operator intervention required.' >&2
  fi
  exit 1
fi
ln -sfn "$release" "$base/current.next"
mv -Tf "$base/current.next" "$base/current"
