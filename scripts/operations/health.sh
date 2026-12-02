#!/usr/bin/env bash
# Fixed local Compose liveness only; no .env, credentials or redirects.
set -euo pipefail
[[ $# -eq 0 ]] || { echo 'FAIL: no arguments accepted' >&2; exit 2; }
umask 077
body="$(mktemp)"
trap 'rm -f -- "$body"' EXIT
failed=0
probe() {
  local service="$1" port="$2" code
  if code="$(curl -q --silent --noproxy '*' --proto '=http' --max-redirs 0 \
    --connect-timeout 1 --max-time 3 --max-filesize 4096 --output "$body" \
    --write-out '%{http_code}' "http://127.0.0.1:$port/health" 2>/dev/null)" \
    && [[ "$code" == 200 ]] \
    && python3 -c 'import json,sys; v=json.load(open(sys.argv[1])); sys.exit(0 if isinstance(v,dict) and v.get("status")=="ok" and v.get("service")==sys.argv[2] else 1)' \
      "$body" "$service" 2>/dev/null; then
    printf '%s liveness=ok\n' "$service"
  else
    printf '%s liveness=failed\n' "$service"
    failed=1
  fi
}
probe web 3000
probe api 3001
probe ai 8000
exit "$failed"
