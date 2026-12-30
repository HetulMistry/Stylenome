#!/usr/bin/env bash
# The timer holds deploy.lock before resolving the current release.
set -euo pipefail
umask 077
project=${1:?Compose project}
recipient=${2:?age public key file}
destination=${3:?backup directory}
[[ "$project" == stylenome || "$project" =~ ^stylenome-drill-[a-z0-9-]+$ ]]
release=$(basename "$(cd "$(dirname "$0")/../.." && pwd -P)")
[[ "$release" =~ ^[A-Za-z0-9._-]+$ ]]
key=$(cat "$recipient")
[[ "$key" =~ ^age1[a-z0-9]+$ ]]
age -r "$key" </dev/null >/dev/null
mkdir -p "$destination"
archive="$destination/$(date -u +%Y%m%dT%H%M%SZ)-$release.tar.gz.age"
[[ ! -e "$archive" ]]
docker image inspect mongo:7 >/dev/null

mounts=()
for volume in postgres mongo auth artifacts; do
  name="${project}_$volume"
  [[ "$(docker volume inspect -f '{{index .Labels "com.docker.compose.project"}}' "$name")" == "$project" ]]
  mounts+=(--volume "$name:/snapshot/$volume:ro")
done

# Remember exact running containers. Never start a service the operator had stopped.
# The gateway uses no volume, so it stays up and tells visitors to wait.
declare -A ids
services=(api worker postgres mongo)
for service in "${services[@]}"; do
  id=$(docker ps -q --filter "label=com.docker.compose.project=$project" \
    --filter "label=com.docker.compose.service=$service")
  if [[ -z "$id" && "$project" != stylenome && "$service" == worker ]]; then
    continue
  fi
  [[ "$id" =~ ^[a-f0-9]+$ ]] || { echo "Expected one running $service" >&2; exit 1; }
  ids[$service]=$id
done

partial=$(mktemp "$destination/.partial.XXXXXXXX")
stopped=()
resume() {
  local failed=0 i id deadline=$((SECONDS + 240))
  for ((i=${#stopped[@]}-1; i>=0; i--)); do
    id=${stopped[i]}
    docker start "$id" >/dev/null || { failed=1; continue; }
    until [[ "$(docker inspect -f '{{.State.Health.Status}}' "$id")" == healthy ]]; do
      if (( SECONDS >= deadline )); then
        echo "Startup health check failed for $id" >&2
        failed=1
        break
      fi
      sleep 2
    done
  done
  stopped=()
  return "$failed"
}
cleanup() {
  local result=$?
  trap - EXIT
  resume || result=1
  rm -f -- "$partial"
  exit "$result"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
for service in "${services[@]}"; do
  id=${ids[$service]:-}
  [[ -n "$id" ]] || continue
  stopped+=("$id")
  docker stop -t 90 "$id" >/dev/null
  [[ "$(docker inspect -f '{{.State.Status}}:{{.State.ExitCode}}' "$id")" == exited:0 ]] ||
    { echo "$service did not shut down cleanly" >&2; exit 1; }
done
for volume in postgres mongo auth artifacts; do
  writers=$(docker ps -q --filter "volume=${project}_$volume")
  [[ -z "$writers" ]] || { echo "Volume still in use: $volume" >&2; exit 1; }
done
docker run --rm --pull=never --network none "${mounts[@]}" --entrypoint tar mongo:7 \
  --numeric-owner -C /snapshot -czf - postgres mongo auth artifacts |
  age -r "$key" >"$partial"
# Keep a complete backup even when a service fails its subsequent health check.
mv "$partial" "$archive"
echo "Encrypted backup: $archive"
resume
