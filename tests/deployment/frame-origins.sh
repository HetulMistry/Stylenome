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
  'echo "server { listen 3000; listen 4000; return 200; }" > /etc/nginx/conf.d/default.conf; exec nginx -g "daemon off;"' >/dev/null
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
  if [[ "${actual%% }" != "200 frame-ancestors $wanted" ]]; then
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
echo "Only the public pages can be framed, and only by the named site."
