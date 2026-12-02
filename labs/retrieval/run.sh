#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
image='pgvector/pgvector@sha256:e04af45eb526378554a24ed05b37d9ea56fd623feca9adf264d4f47d875c9a93'
mode="${1:-pgvector}"
[[ $# -le 1 && ( "$mode" == pgvector || "$mode" == reference ) ]]
space="$(df -Pk . | awk 'NR==2 {print $4}')"
if [[ "$mode" == pgvector ]]; then
  (( space >= 1024*1024 )) || { echo 'Reserve 1 GiB for the PostgreSQL image and model'; exit 1; }
else
  (( space >= 128*1024 ))
fi
temp="$(mktemp -d)"
container=''
cleanup() {
  if [[ -n "$container" ]]; then docker rm -f "$container" >/dev/null; fi
  rm -rf -- "$temp"
}
trap cleanup EXIT
revision=751bff37182d3f1213fa05d7196b954e230abad9
source_url="https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/$revision"
curl --proto '=https' --proto-redir '=https' -fsSL --max-time 120 --max-filesize 25000000 "$source_url/onnx/model_quantized.onnx" -o "$temp/model.onnx"
curl --proto '=https' --proto-redir '=https' -fsSL --max-time 60 --max-filesize 1000000 "$source_url/tokenizer.json" -o "$temp/tokenizer.json"
uv run --locked --no-sync python -m unittest -v
if [[ "$mode" == reference ]]; then
  uv run --locked --no-sync python evaluate.py --reference-only "$temp"
  exit
fi
export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
container="$(docker run --platform linux/amd64 --cap-drop NET_RAW --cpus=1 --memory=512m -d \
  --tmpfs /var/lib/postgresql/data:size=160m -p 127.0.0.1::5432 \
  -e POSTGRES_USER=ami_retrieval -e POSTGRES_DB=ami_retrieval -e POSTGRES_PASSWORD "$image")"
unset POSTGRES_PASSWORD
[[ "$container" =~ ^[0-9a-f]{64}$ ]]
address="$(docker port "$container" 5432/tcp)"
[[ "$address" =~ ^127\.0\.0\.1:([0-9]+)$ ]]
export AMI_RETRIEVAL_PORT="${BASH_REMATCH[1]}"
export AMI_RETRIEVAL_PASSWORD="$(docker exec "$container" printenv POSTGRES_PASSWORD)"
export AMI_RETRIEVAL_OWNED_DB=1
for attempt in {1..30}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U ami_retrieval -d ami_retrieval >/dev/null; then break; fi
  sleep 1
done
docker exec "$container" pg_isready -h 127.0.0.1 -U ami_retrieval -d ami_retrieval
uv run --locked --no-sync python evaluate.py "$temp"
