#!/usr/bin/env bash
# Exercise the production stop/restart order without touching the Docker daemon.
set -euo pipefail
tmp=$(mktemp -d)
export tmp
trap 'rm -rf -- "$tmp"' EXIT
echo age1fixture > "$tmp/recipient"
age() { cat; }
docker() {
  case "$1" in
    image) return 0 ;;
    volume) echo stylenome ;;
    ps)
      case "${!#}" in
        *service=gateway) echo a ;;
        *service=api) echo b ;;
        *service=worker) echo c ;;
        *service=postgres) echo d ;;
        *service=mongo) echo e ;;
        volume=*) return 0 ;;
        *) return 1 ;;
      esac ;;
    inspect)
      case "$3" in
        *Health*) echo healthy ;;
        *) echo exited:0 ;;
      esac ;;
    stop) echo "stop ${!#}" >> "$tmp/actions" ;;
    start) echo "start $2" >> "$tmp/actions" ;;
    run) echo incomplete; return 1 ;;
    *) return 1 ;;
  esac
}
export -f docker age
if bash infrastructure/deploy/backup.sh stylenome "$tmp/recipient" "$tmp/backups"; then
  echo "Published a failed snapshot" >&2
  exit 1
fi
[[ -z "$(ls -A "$tmp/backups")" ]]
diff -u "$tmp/actions" - <<'EXPECTED'
stop a
stop b
stop c
stop d
stop e
start e
start d
start c
start b
start a
EXPECTED
