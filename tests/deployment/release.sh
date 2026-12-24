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
  [[ " $* " == *" up "* ]] || return 0
  if [[ " $* " == *"/candidate/compose.yml "* ]]; then
    echo candidate >> "$HOME/starts"
    [[ " $* " == *" --wait "* && "$FAIL_STATUS" != unhealthy ]]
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

reject() {
  : > "$HOME/starts"
  : > "$HOME/rollback"
  if FAIL_URL="http://127.0.0.1:$1" FAIL_STATUS="$2" bash "$script"; then
    echo "Unexpected promotion for $1" >&2
    exit 1
  fi
  [[ "$(cat "$HOME/starts")" == $'candidate\nold' ]]
  [[ "$(readlink "$base/current")" == "$old" ]]
  [[ "$(cat "$HOME/rollback")" == verified ]]
}

reject worker unhealthy
reject 8080/ready 302
reject 8080/api/v1/projects 200
reject 8080/api/v1/auth/sessions 200
reject 8081/api/v1/auth/sessions 200
reject 8081/api/v1/auth/session 200
reject 8081/api/v1/projects 200
FAIL_URL='' FAIL_STATUS='' bash "$script"
[[ "$(readlink "$base/current")" == "$candidate" ]]
