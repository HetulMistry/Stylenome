#!/usr/bin/env bash
set -euo pipefail

# Take the web app and the API away from a disposable stack. The gateway has to
# answer for both, with a page for a person and with JSON for a program.
stack=(docker compose -f compose.yml -f compose.vps.yml)
ask() {
  curl -q --noproxy '*' --max-time 20 -sS -w '\n%{http_code} %{content_type}' "$@"
}
check() {
  if [[ "$1" != $2 ]]; then
    echo "Expected $2, got: ${1:0:300}" >&2
    exit 1
  fi
}

trap '"${stack[@]}" up -d --wait' EXIT
"${stack[@]}" stop --timeout 10 web api
check "$(ask http://127.0.0.1:8080/dashboard)" '<!doctype html>*Stylenome is not answering*50[24] text/html'
check "$(ask http://127.0.0.1:8080/api/v1/auth/session)" '{"code":"UNAVAILABLE","message":*"requestId":*50[24] application/json'
check "$(head -c 20000 /dev/zero | ask --data-binary @- http://127.0.0.1:8080/api/v1/auth/login)" '{"code":"INVALID_REQUEST","message":*413 application/json'
