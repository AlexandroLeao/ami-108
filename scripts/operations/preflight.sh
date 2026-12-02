#!/usr/bin/env bash
# Read-only Linux resource snapshot. No environment dump or network calls.
set -euo pipefail
[[ $# -eq 0 ]] || { echo 'FAIL: no arguments accepted' >&2; exit 2; }
[[ "$(uname -s)" == Linux ]] || { echo 'FAIL: Linux required' >&2; exit 1; }
for tool in bash curl python3 git awk df getconf; do
  command -v "$tool" >/dev/null || { printf 'FAIL: missing %s\n' "$tool" >&2; exit 1; }
done
root="$(cd -- "$(dirname -- "$0")/../.." && pwd -P)"
cpu="$(getconf _NPROCESSORS_ONLN)"
mem="$(awk '$1=="MemAvailable:" {print int($2/1024)}' /proc/meminfo)"
disk="$(df -Pk -- "$root" | awk 'NR==2 {print int($4/1024)}')"
for value in "$cpu" "$mem" "$disk"; do
  [[ "$value" =~ ^[0-9]+$ ]] || { echo 'FAIL: invalid resource reading' >&2; exit 1; }
done
printf 'online_cpus=%s available_memory_mib=%s free_disk_mib=%s\n' "$cpu" "$mem" "$disk"
if (( cpu < 1 || mem < 256 || disk < 512 )); then
  echo 'FAIL: below minimum read-only lab resource floor' >&2
  exit 1
fi
echo 'PASS: resource preflight (not a capacity guarantee)'
