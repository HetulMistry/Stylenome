#!/usr/bin/env bash
set -euo pipefail

expect_status() {
  local expected="$1" url="http://127.0.0.1:$2" actual
  actual=$(curl -q --noproxy '*' --max-time 10 -sS -o /dev/null -w '%{http_code}' "$url")
  if [[ "$actual" != "$expected" ]]; then
    echo "$url returned $actual, expected $expected" >&2
    exit 1
  fi
}

expect_status 200 8080/ready
expect_status 200 8080/
expect_status 200 8080/api/v1/auth/session
expect_status 401 8080/api/v1/auth/sessions
expect_status 401 8080/api/v1/projects
expect_status 200 8081/
expect_status 404 8081/api/v1/auth/session
expect_status 404 8081/api/v1/auth/sessions
expect_status 404 8081/api/v1/projects
