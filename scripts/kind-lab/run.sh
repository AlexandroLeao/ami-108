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
    local clusters
    if ! clusters="$(kind get clusters)"; then
      echo 'FAIL: could not verify cluster removal'
      rc=1
    elif grep -Fxq "$name" <<< "$clusters"; then
      echo 'FAIL: owned cluster still present'
      rc=1
    else
      echo 'PASS: owned cluster removed'
    fi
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
# Export classic single-platform archives directly. The kind node must not
# resolve an index with attestation manifests or non-local platform blobs.
build_archive() {
  local service="$1"
  shift
  docker buildx build --platform linux/amd64 --provenance=false --sbom=false \
    --progress=plain --tag "ami108-$service:kind-lab" \
    --output "type=docker,dest=$tmp/$service.tar" "$@"
}
build_archive api -f infra/node.Dockerfile --target api .
build_archive web -f infra/node.Dockerfile --target web .
build_archive ai services/ai
docker pull --platform linux/amd64 postgres:17.12-alpine
docker image save --platform linux/amd64 -o "$tmp/db.tar" postgres:17.12-alpine
created=1
kind create cluster --name "$name" --kubeconfig "$KUBECONFIG" --config infra/kind/cluster.yaml --image kindest/node:v1.35.8@sha256:07b2536e30b803ed61d1677a79df6115f798ce64c80f9e22f6ed45afd09323c0 --wait 120s
[[ "$(kubectl config current-context)" == "kind-$name" ]]
server="$(kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}')"
[[ "$server" =~ ^https://127\.0\.0\.1:[0-9]+$ ]]
for service in api web ai db; do
  printf 'Importing %s archive\n' "$service"
  kind load image-archive --name "$name" "$tmp/$service.tar"
  rm -- "$tmp/$service.tar"
done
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
