#!/usr/bin/env bash
set -euo pipefail
umask 077

root=$(cd -- "$(dirname -- "$0")/.." && pwd)
lab=$(cd -- "${AMI_OBSERVABILITY_LAB:?Set AMI_OBSERVABILITY_LAB to a private temporary directory}" && pwd)
grafana=${AMI_GRAFANA_HOME:?Set AMI_GRAFANA_HOME to the Grafana 12.4.16 distribution}
prometheus=${AMI_PROMETHEUS_BIN:?Set AMI_PROMETHEUS_BIN to Prometheus 3.16.0}
promtool=${AMI_PROMTOOL_BIN:?Set AMI_PROMTOOL_BIN to promtool 3.16.0}
for tool in "$prometheus" "$promtool"; do
  [[ $("$tool" --version) == *'version 3.16.0 '* ]]
done
[[ $("$grafana/bin/grafana" --version) == 'grafana version 12.4.16' ]]
[[ $(< "$lab/scrape-token") =~ ^[A-Za-z0-9_-]{32,128}$ ]]
[[ $(< "$lab/grafana-password") =~ ^[A-Za-z0-9_-]{32,128}$ ]]
[[ ! -e "$lab/grafana-data" && ! -e "$lab/tsdb" ]]
mkdir -p "$lab/grafana-plugins"
cp "$root/infra/prometheus/prometheus.yml" "$lab/prometheus.yml"
install -m 644 "$root/infra/tempo/tempo.yml" "$lab/tempo.yml"
"$promtool" check config "$lab/prometheus.yml"

tempo_id=
prometheus_pid=
grafana_pid=
cleanup() {
  if [[ -n "$grafana_pid" ]]; then kill "$grafana_pid" 2>/dev/null || true; fi
  if [[ -n "$prometheus_pid" ]]; then kill "$prometheus_pid" 2>/dev/null || true; fi
  if [[ -n "$tempo_id" ]]; then
    docker logs "$tempo_id" > "$lab/tempo.log" 2>&1 || true
    docker stop "$tempo_id" >/dev/null 2>&1 || true
  fi
  wait || true
}
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

tempo_id=$(docker run --pull=never --rm -d --network host --cpus .75 --memory 512m \
  --env GOMAXPROCS=1 --env GOMEMLIMIT=300MiB \
  --tmpfs /tmp/ami-tempo:rw,size=96m,mode=1777 \
  --mount "type=bind,src=$lab/tempo.yml,dst=/etc/ami-tempo.yml,readonly" \
  grafana/tempo:2.10.10 -config.file=/etc/ami-tempo.yml -target=all)
printf '%s\n' "$tempo_id" > "$lab/tempo-id"

GOMAXPROCS=1 GOMEMLIMIT=160MiB "$prometheus" --config.file="$lab/prometheus.yml" \
  --storage.tsdb.path="$lab/tsdb" --web.listen-address=127.0.0.1:19090 \
  > "$lab/prometheus.log" 2>&1 &
prometheus_pid=$!
printf '%s\n' "$prometheus_pid" > "$lab/prometheus-pid"

GOMAXPROCS=1 GOMEMLIMIT=300MiB \
  GF_PATHS_DATA="$lab/grafana-data" GF_PATHS_LOGS="$lab/grafana-logs" \
  GF_PATHS_PLUGINS="$lab/grafana-plugins" GF_PATHS_PROVISIONING="$root/infra/grafana/provisioning" \
  GF_SECURITY_ADMIN_USER=ami-lab GF_SECURITY_ADMIN_PASSWORD="$(< "$lab/grafana-password")" \
  AMI_GRAFANA_DASHBOARDS="$root/infra/grafana/dashboards" \
  "$grafana/bin/grafana" server --homepath "$grafana" --config "$root/infra/grafana/grafana.ini" \
  > "$lab/grafana.log" 2>&1 &
grafana_pid=$!
printf '%s\n' "$grafana_pid" > "$lab/grafana-pid"

for endpoint in http://127.0.0.1:19090/-/ready http://127.0.0.1:13000/api/health http://127.0.0.1:3200/ready; do
  for ((try=0; try<150; try++)); do
    if curl -fsS --max-time 1 "$endpoint" >/dev/null 2>&1; then break; fi
    kill -0 "$prometheus_pid" "$grafana_pid"
    sleep .3
  done
  curl -fsS --max-time 1 "$endpoint" >/dev/null
done
printf 'Local Grafana, Tempo and Prometheus are ready. Stop this process to end collection.\n'
wait -n "$grafana_pid" "$prometheus_pid"
