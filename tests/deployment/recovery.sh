#!/usr/bin/env bash
# Run from the repo root with the matching API image already built.
set -euo pipefail
umask 077
tmp=$(mktemp -d)
nonce=$(node -p "crypto.randomUUID()")
source_project="stylenome-drill-$nonce"
target="stylenome-restore-$nonce"
export POSTGRES_PASSWORD="fixture-$nonce"
stack() {
  local project=$1
  shift
  docker compose -p "$project" -f compose.yml -f compose.vps.yml -f infrastructure/deploy/recovery.yml "$@"
}
cleanup() {
  stack "$target" down -v
  stack "$source_project" down -v
  rm -rf -- "$tmp"
}
trap cleanup EXIT
age-keygen -o "$tmp/identity" 2>/dev/null
age-keygen -y "$tmp/identity" > "$tmp/recipient"
stack "$source_project" up -d --wait --no-deps postgres mongo redis
stack "$source_project" run --rm --no-deps -T api node /app/packages/database/dist/migrate.js
dna=$(bun -e 'import {siteFixture} from "./tests/site-fixture.ts"; console.log(JSON.stringify(siteFixture([{file:"1-1440.jpg",path:"/",width:1440}])))')
fixture=$(stack "$source_project" run --rm --no-deps -T -e "DNA=$dna" api node --input-type=module < tests/deployment/seed-recovery.mjs)
docker run --rm --network none --pull=never -v "${source_project}_artifacts:/artifacts" \
  --entrypoint sh mongo:7 -c 'echo fixture-artifact > /artifacts/fixture.txt'
stack "$source_project" up -d --no-deps --wait --no-build api
verify() {
  stack "$1" exec -T -e "FIXTURE=$fixture" -e "RESTORED=$2" api node --input-type=module < tests/deployment/check-recovery.mjs || return 1
  printf '%s\n' owner@example.test fixture-password |
    stack "$1" exec -T api node --input-type=module -e "$(cat infrastructure/deploy/verify-restore.mjs)"
}
original=$(verify "$source_project" no)
[[ "$original" == *'"saved":true'* && "$original" == *'"sha256":'* ]]
bash infrastructure/deploy/backup.sh "$source_project" "$tmp/recipient" "$tmp"
[[ "$(verify "$source_project" no)" == "$original" ]]

archive=("$tmp"/*.tar.gz.age)
[[ ${#archive[@]} == 1 && -s "${archive[0]}" ]]
head -c 1024 "${archive[0]}" > "$tmp/truncated"
restore() {
  bash infrastructure/deploy/restore.sh "$1" "$2" "$target"
}
age-keygen -o "$tmp/wrong" 2>/dev/null
if restore "${archive[0]}" "$tmp/wrong"; then exit 1; fi
if restore "$tmp/truncated" "$tmp/identity"; then exit 1; fi
restore "${archive[0]}" "$tmp/identity"
if restore "${archive[0]}" "$tmp/identity"; then exit 1; fi
stack "$target" up -d --no-deps --wait --no-build redis api
[[ "$(verify "$target" yes)" == "$original" ]]
[[ "$(verify "$source_project" no)" == "$original" ]]
echo "Recovery rehearsal passed in ${SECONDS}s."
