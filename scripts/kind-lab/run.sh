#!/usr/bin/env bash
# Own only one temporary kind cluster on the standard repository runner.
set -euo pipefail
[[ "$#" == 0 && "$GITHUB_ACTIONS" == true && "$GITHUB_REPOSITORY" == AlexandroLeao/ami-108 ]]
[[ "$GITHUB_RUN_ID" =~ ^[0-9]+$ && "$GITHUB_RUN_ATTEMPT" =~ ^[0-9]+$ ]]
name="ami108-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
tmp="$(mktemp -d "$RUNNER_TEMP/ami-kind.XXXXXX")"
export KUBECONFIG="$tmp/kubeconfig"
export KIND_EXPERIMENTAL_PROVIDER=docker
created=0
forward=""
cleanup() {
  rc=$?
  trap - EXIT
  if [[ -n "$forward" ]]; then kill "$forward" 2>/dev/null || true; wait "$forward" 2>/dev/null || true; fi
  if (( created )); then
    if ! kind delete cluster --name "$name"; then rc=1; fi
    if kind get clusters | grep -Fxq "$name"; then echo 'FAIL: owned cluster still present'; rc=1; else echo 'PASS: owned cluster removed'; fi
  fi
  rm -rf -- "$tmp"
  exit "$rc"
}
trap cleanup EXIT
[[ "$(uname -m)" == x86_64 ]]
disk="$(df -Pk . | awk 'NR==2 {print $4}')"
mem="$(awk '$1=="MemAvailable:" {print $2}' /proc/meminfo)"
cpu="$(getconf _NPROCESSORS_ONLN)"
printf 'preflight disk_kib=%s available_memory_kib=%s cpus=%s\n' "$disk" "$mem" "$cpu"
(( disk >= 8*1024*1024 && mem >= 3*1024*1024 && cpu >= 2 ))
! kind get clusters | grep -Fxq "$name"
python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",13000)); s.close()'
docker build --progress=plain -f infra/node.Dockerfile --target api -t ami108-api:kind-lab .
docker build --progress=plain -f infra/node.Dockerfile --target web -t ami108-web:kind-lab .
docker build --progress=plain -t ami108-ai:kind-lab services/ai
docker pull postgres:17.12-alpine
docker image inspect --format '{{.RepoTags}} {{.Id}} {{.Size}}' ami108-api:kind-lab ami108-web:kind-lab ami108-ai:kind-lab postgres:17.12-alpine
created=1
kind create cluster --name "$name" --kubeconfig "$KUBECONFIG" --config infra/kind/cluster.yaml --image kindest/node:v1.35.8@sha256:07b2536e30b803ed61d1677a79df6115f798ce64c80f9e22f6ed45afd09323c0 --wait 120s
[[ "$(kubectl config current-context)" == "kind-$name" ]]
server="$(kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}')"
[[ "$server" =~ ^https://127\.0\.0\.1:[0-9]+$ ]]
kind load docker-image --name "$name" ami108-api:kind-lab ami108-web:kind-lab ami108-ai:kind-lab postgres:17.12-alpine
kubectl create namespace ami108-lab
db_password="$(openssl rand -hex 24)"
api_token="$(openssl rand -hex 24)"
ai_token="$(openssl rand -hex 24)"
kubectl -n ami108-lab create secret generic lab-credentials \
  --from-literal=db-password="$db_password" \
  --from-literal=db-url="postgresql://ami_kind:$db_password@db:5432/ami_kind?schema=public" \
  --from-literal=api-token="$api_token" --from-literal=ai-token="$ai_token"
unset db_password api_token ai_token
kubectl apply -f infra/kind/dependencies.json
kubectl -n ami108-lab rollout status deployment/db --timeout=120s
kubectl -n ami108-lab rollout status deployment/ai --timeout=120s
kubectl apply -f infra/kind/application.json
kubectl -n ami108-lab rollout status deployment/api --timeout=150s
kubectl -n ami108-lab rollout status deployment/web --timeout=120s
kubectl -n ami108-lab get pods,services
kubectl -n ami108-lab port-forward --address 127.0.0.1 svc/web 13000:3000 >"$tmp/forward.log" 2>&1 &
forward=$!
python3 scripts/kind-lab/smoke.py
kubectl -n ami108-lab get pods,services
