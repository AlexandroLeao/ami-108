# AMI-12 semantic retrieval laboratory

[Issue #131](https://github.com/AlexandroLeao/ami-108/issues/131) owns this
isolated retrieval experiment. The game uses its existing PostgreSQL, Prisma
schema and FastAPI provider. The laboratory has no runtime integration.

## Reproduce

On Linux amd64, provide Python 3.12, uv, Docker, two CPU threads and at least
1 GiB free storage. Run these commands from the repository root.

```bash
uv sync --project labs/retrieval --locked
bash labs/retrieval/run.sh
```

The launcher downloads roughly 23 MiB of fixed, checksum-verified artifacts
from the [Apache-2.0 MiniLM model conversion](https://huggingface.co/Xenova/all-MiniLM-L6-v2/tree/751bff37182d3f1213fa05d7196b954e230abad9).
ONNX Runtime uses the CPU provider, two inference threads, masked mean pooling
and L2 normalization. This English model emits 384-dimensional vectors.
No corpus or query text leaves the process. The disposable PostgreSQL 17
container runs pgvector 0.8.2 and binds a random port only to loopback. Its
credentials are generated per run and its database is stored in tmpfs.

The synthetic fixture contains eight documents. The loader normalizes
paragraphs, deduplicates by content hash, and assigns stable document and
paragraph IDs plus synthetic source references. PostgreSQL enforces the
vector dimension. Search uses parameterized exact cosine distance, with a
stable chunk ID tie-breaker. The corpus is too small to justify HNSW or IVFFlat.
A cosine score below 0.33 excludes a candidate from context. This is a lab
threshold rather than a calibrated confidence estimate.

## Evidence

Local CPU inference with the quantized model and NumPy exact reference search
measured recall@3 1.00, precision@3 0.40 and MRR 0.90 across five labeled
answerable queries, including one ambiguous query. The sixth query correctly
returned no supported context. Reference median latency was about 1.76 ms,
maximum 2.52 ms and peak process RSS about 121 MiB. This small English fixture
does not support generalization or multilingual quality claims. Some
low-relevance candidates survived the context cutoff. No text generation was
evaluated.

The local pgvector image pull exceeded available disk. The dedicated standard
runner workflow exercises repeated ingestion, real PostgreSQL ranking,
relevance, abstention, and measured latency and resources. Use
`bash labs/retrieval/run.sh reference` to run inference and reference ranking
without PostgreSQL. Reference-mode timing excludes database I/O.

## Infrastructure checkpoint and rollback

AMI-10 is integrated at `95484c1067dfc502d17c8cf76fb94537c1ed67cb`.
Post-merge [regression](https://github.com/AlexandroLeao/ami-108/actions/runs/46952357115)
and [kind](https://github.com/AlexandroLeao/ami-108/actions/runs/46952357183)
passed. The kind smoke verified a synthetic session, receipt and replay across
API pod replacement and teardown. External AWS deployment remains explicitly
deferred in [issue #130](https://github.com/AlexandroLeao/ami-108/issues/130).
Linux checks, offline IAM policy, mock Terraform and temporary Kubernetes
do not establish AWS infrastructure operation.

Stop only the disposable owned container on interruption. The laboratory can
be reverted with a Git revert and needs no game database restoration.
