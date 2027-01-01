#!/usr/bin/env bash
set -euo pipefail

# Run the real gateway configuration in front of a stand-in for the web app and
# the API. Only the public pages of the domain may appear inside a named site.
image=nginxinc/nginx-unprivileged:stable-alpine
name="stylenome-frames-$RANDOM-$RANDOM"
friend=https://portfolio.example.com
trap 'docker rm -f "$name-app" "$name-open" "$name-shut" >/dev/null 2>&1 || true; docker network rm "$name" >/dev/null 2>&1 || true' EXIT

docker network create "$name" >/dev/null
docker run -d --name "$name-app" --network "$name" --network-alias web --network-alias api \
  --entrypoint sh "$image" -c \
  'echo "server { listen 3000; listen 4000; add_header Content-Security-Policy app-policy; default_type text/html; return 200; }" > /etc/nginx/conf.d/default.conf; exec nginx -g "daemon off;"' >/dev/null
gateway() {
  docker run -d --name "$name-$1" --network "$name" -e STYLENOME_DOMAIN=stylenome.test \
    -e STYLENOME_OPEN_SIGNUP= -e "STYLENOME_FRAME_ORIGINS=$2" \
    -v "$PWD/infrastructure/nginx/stylenome.conf:/etc/nginx/templates/default.conf.template:ro" \
    "$image" >/dev/null
}
gateway open "$friend"
gateway shut ""

expect() {
  local gateway=$1 port=$2 host=$3 path=$4 wanted=$5 actual
  actual=$(docker exec "$name-$gateway" curl -q -sS --path-as-is --retry 10 --retry-connrefused --retry-delay 1 \
    -o /dev/null -w '%{http_code} %header{content-security-policy}' -H "Host: $host" "http://127.0.0.1:$port$path")
  if [[ "${actual// ;/;}" != "200 frame-ancestors $wanted; app-policy" ]]; then
    echo "$gateway $port$path returned '$actual', expected '$wanted'" >&2
    exit 1
  fi
}
for path in / /about /guides /guides/ /guides/extract-design-tokens '/?from=portfolio'; do
  expect open 8082 stylenome.test "$path" "'self' $friend"
  expect shut 8082 stylenome.test "$path" "'self'"
done
for path in /login /signup /password /forgot /scan /app /dashboard /dashboard/guides /share/token \
  /api/v1/auth/session /about/../login /guides/../dashboard /guides/a/b; do
  expect open 8082 stylenome.test "$path" "'self'"
done
# The operator port is not public, so nothing may frame it.
expect open 8080 127.0.0.1 / "'self'"

# The admin panel answers on its own host only, and that host serves nothing else.
status() {
  local host=$1 path=$2 wanted=$3 actual
  actual=$(docker exec "$name-open" curl -q -sS --path-as-is -o /dev/null -w '%{http_code}' \
    -H "Host: $host" "http://127.0.0.1:8082$path")
  if [[ "$actual" != "$wanted" ]]; then
    echo "$host$path returned $actual, expected $wanted" >&2
    exit 1
  fi
}
admin=admin.stylenome.test
expect open 8082 "$admin" / "'none'"
for path in '/?google' /admin /admin/ /icon.svg /_astro/a.js /api/v1/admin /api/v1/admin/login; do
  status "$admin" "$path" 200
done
for path in /admin/other /login /dashboard /ready /api/v1/auth/session /api/v1/library /api/v1/administrator; do
  status "$admin" "$path" 404
done
for path in /admin /admin/ /%61dmin //admin/ /api/v1/admin /api/v1/admin/login /api/v1//admin /guides/../admin; do
  status stylenome.test "$path" 404
done
# Both hosts send the same headers with a page.
for host in stylenome.test "$admin"; do
  headers=$(docker exec "$name-open" curl -q -sS -D - -o /dev/null -H "Host: $host" http://127.0.0.1:8082/ | tr -d '\r')
  for header in 'Cross-Origin-Embedder-Policy: credentialless' 'Integrity-Policy: blocked-destinations=()' \
    'Clear-Site-Data: "clientHints"' 'X-XSS-Protection: 0'; do
    grep -qxF "$header" <<<"$headers" || { echo "$host does not send $header" >&2; exit 1; }
  done
done
echo "Only the public pages can be framed, and only by the named site. The admin panel stays on its host."
