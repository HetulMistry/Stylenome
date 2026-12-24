#!/usr/bin/env bash
set -euo pipefail
umask 077
archive=${1:?encrypted backup}
identity=${2:?age identity file}
project=${3:?new stylenome-restore-NAME project}
archive=$(realpath "$archive")
identity=$(realpath "$identity")
[[ -f "$archive" && -f "$identity" ]]
[[ "$project" =~ ^stylenome-restore-[a-z0-9-]+$ ]] || exit 1
cd "$(dirname "$0")/../.."
stack=(docker compose -p "$project" -f compose.yml -f compose.vps.yml -f infrastructure/deploy/recovery.yml)
existing=$(docker ps -aq --filter "label=com.docker.compose.project=$project")
volumes=$(docker volume ls -q --filter "name=^${project}_")
networks=$(docker network ls -q --filter "name=^${project}_")
[[ -z "$existing$volumes$networks" ]] || { echo "Restore requires a new project" >&2; exit 1; }
# Authenticate the complete stream before creating resources or extracting anything.
age -d -i "$identity" "$archive" >/dev/null
"${stack[@]}" up --no-start --no-deps --no-build postgres mongo api
mounts=()
for volume in postgres mongo auth artifacts; do
  name="${project}_$volume"
  [[ "$(docker volume inspect -f '{{index .Labels "com.docker.compose.project"}}' "$name")" == "$project" ]]
  mounts+=(--volume "$name:/snapshot/$volume")
done
age -d -i "$identity" "$archive" |
  docker run --rm -i --pull=never --network none "${mounts[@]}" --entrypoint tar mongo:7 \
    --numeric-owner -C /snapshot -xzpf - postgres mongo auth artifacts
"${stack[@]}" up -d --no-deps --wait --wait-timeout 180 postgres mongo
"${stack[@]}" run --rm --no-deps -T api node /app/packages/database/dist/reset-sessions.js operator
echo "Restored $project in ${SECONDS}s. API, gateway and worker remain offline."
