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
  local files=(-f "$dir/compose.yml" -f "$dir/compose.vps.yml")
  if grep -Eq '^STYLENOME_DOMAIN=.' "$base/.env" && [[ -f "$dir/compose.domain.yml" ]]; then
    files+=(-f "$dir/compose.domain.yml")
  fi
  docker compose -p stylenome --env-file "$base/.env" "${files[@]}" "$@"
}
start() {
  stack "$1" up -d --wait --wait-timeout 240 "${@:2}"
}
# Replaced all at once, the site is gone until every health check has passed.
# One layer at a time, the gateway keeps answering and is replaced in a second.
replace() {
  stack "$release" build &&
    start "$release" scanner &&
    start "$release" api web &&
    start "$release" --no-deps worker &&
    start "$release" --no-deps gateway
}
activate() {
  # Rollback must probe the routes supported by the previous version.
  local checks="$1/infrastructure/deploy/check.sh"
  [[ -f "$checks" ]] || checks="$release/infrastructure/deploy/check.sh"
  start "$1" && bash "$checks"
}
stack "$release" config --quiet
if replace && activate "$release" &&
  ln -sfnT "$release" "$base/current.next" &&
  mv -Tf "$base/current.next" "$base/current"; then
  echo "Activated $release"
else
  stack "$release" ps || true
  if [[ -f "$previous/compose.vps.yml" && "$previous" != "$release" ]]; then
    echo 'Rebuilding previous application release. Database migrations are retained.' >&2
    { stack "$previous" build && activate "$previous"; } ||
      echo 'Rollback failed. Operator intervention required.' >&2
  fi
  exit 1
fi
