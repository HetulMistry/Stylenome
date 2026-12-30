#!/usr/bin/env bash
set -euo pipefail

# Run the real release and symlink logic with a disposable home and no network.
HOME=$(mktemp -d)
export HOME
trap 'rm -rf -- "$HOME"' EXIT
base="$HOME/stylenome"
old="$base/releases/old"
candidate="$base/releases/candidate"
mkdir -p "$old" "$candidate/infrastructure"
cp -r infrastructure/deploy "$candidate/infrastructure/"
mkdir -p "$old/infrastructure/deploy"
echo 'echo verified >> "$HOME/rollback"' > "$old/infrastructure/deploy/check.sh"
touch "$old/compose.vps.yml"
echo 'POSTGRES_PASSWORD=fixture_password_for_tests_only' > "$base/.env"
ln -s "$old" "$base/current"

docker() {
  local all="$*"
  [[ " $all " == *" up "* ]] || return 0
  if [[ "$all" == *"/candidate/compose.yml "* ]]; then
    echo "candidate${all##*--wait-timeout 240}" >> "$HOME/starts"
    [[ "$all" == *" --wait "* && "$FAIL_STATUS" != unhealthy ]]
  else
    echo old >> "$HOME/starts"
  fi
}
curl() {
  local target="${!#}"
  if [[ "$(tail -1 "$HOME/starts")" == candidate && "$target" == "$FAIL_URL" ]]; then
    echo "$FAIL_STATUS"
    return
  fi
  case "$target" in
    http://127.0.0.1:8080/api/v1/projects|http://127.0.0.1:8080/api/v1/auth/sessions) echo 401 ;;
    http://127.0.0.1:8081/api/*) echo 404 ;;
    *) echo 200 ;;
  esac
}
export -f docker curl
script="$candidate/infrastructure/deploy/release.sh"
# The gateway answers for the layers before it, so it is replaced last and alone.
steps='candidate scanner
candidate api web
candidate --no-deps worker
candidate --no-deps gateway
candidate'

reject() {
  : > "$HOME/starts"
  : > "$HOME/rollback"
  if FAIL_URL="http://127.0.0.1:$1" FAIL_STATUS="$2" bash "$script"; then
    echo "Unexpected promotion for $1" >&2
    exit 1
  fi
  [[ "$(cat "$HOME/starts")" == "${3:-$steps}"$'\nold' ]]
  [[ "$(readlink "$base/current")" == "$old" ]]
  [[ "$(cat "$HOME/rollback")" == verified ]]
}

reject scanner unhealthy 'candidate scanner'
reject 8080/ready 302
reject 8080/api/v1/projects 200
reject 8080/api/v1/auth/sessions 200
reject 8081/api/v1/auth/sessions 200
reject 8081/api/v1/auth/session 200
reject 8081/api/v1/projects 200
: > "$HOME/starts"
FAIL_URL='' FAIL_STATUS='' bash "$script"
[[ "$(cat "$HOME/starts")" == "$steps" ]]
[[ "$(readlink "$base/current")" == "$candidate" ]]
