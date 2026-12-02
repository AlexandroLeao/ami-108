# AMI-14 bounded LangGraph workflow

[Issue #135](https://github.com/AlexandroLeao/ami-108/issues/135) builds on the
[AMI-12 retriever](semantic-retrieval-lab.md) and the
[AMI-13 grounded model contract](grounded-response-lab.md).
Use `uv sync --project labs/retrieval --locked` and
`bash labs/retrieval/run.sh` for the end-to-end disposable PostgreSQL run.

```mermaid
flowchart LR
    Input --> Validate --> Retrieve --> Context --> Generate --> Verify --> Answer
    Validate --> Fallback
    Retrieve --> Fallback
    Context --> Fallback
    Generate --> Fallback
    Verify --> Fallback
```

Typed state carries the query, retrieved evidence, proposed response, result
and node path. Each conditional edge routes failures or refusals to a
terminal fallback. The workflow has no cycles, external tools, persistent
checkpointer or autonomous actions. It enforces six processing nodes at most
and uses the same two-second asynchronous deadline as AMI-13. Framework
recursion accounting reserves one superstep to observe completion. Timeout
or exhaustion returns a deterministic fallback without partial state. Both
the LangChain and LangGraph entrypoints explicitly disable LangSmith tracing.

The local reference run passed 12 unit tests and six integration fixtures
with real CPU embeddings and deterministic extraction. Tests cover the full
success path, bad input, no and weak evidence, malformed outputs, nonexistent
sources, retrieval and model failure, deadline and step exhaustion. The
pgvector workflow runs the same integration with real SQL retrieval and tests
that the LangGraph and LangChain results agree. This establishes behavior of
the fixture and failure handling, not general generation or reasoning quality.

## Roadmap checkpoint

| Scope | Delivery and evidence |
| --- | --- |
| AMI-01–05 | Structured logging and correlation, OpenTelemetry, Prometheus, Grafana/Tempo and k6. Runtime instrumentation remains optional and hosted metrics and tracing remain disabled. Dashboards and load tests are local. [Consolidated milestone](observability-performance-milestone.md) |
| AMI-06–07 | SQL profiling and the isolated Redis experiment. The Redis measurements did not justify runtime adoption. [SQL](sql-profiling.md), [Redis](redis-cache-lab.md) |
| AMI-08–10 | Linux/Bash checks and offline IAM, Terraform mock plans and a real disposable kind cluster. None provisions external infrastructure. [Operations](linux-iam-operations.md), [Terraform](terraform-mock-lab.md), [Kubernetes](kind-integration-lab.md) |
| AMI-11 | External AWS deployment deferred, with no real AWS resources created. [Issue #130](https://github.com/AlexandroLeao/ami-108/issues/130) |
| AMI-12–14 | Real CPU embeddings and disposable pgvector, grounded deterministic LangChain responses and a bounded LangGraph workflow. The labs are separate from the game. [Retrieval](semantic-retrieval-lab.md), [chain](grounded-response-lab.md), [workflow issue](https://github.com/AlexandroLeao/ami-108/issues/135) |

No paid infrastructure is required by these labs. The existing game authority,
Groq adapter, schema and hosted services are unchanged. The separate
[Prisma/Effect follow-up](https://github.com/AlexandroLeao/ami-108/issues/119)
remains a tracked security item. A release rollback can revert the scoped lab
commit without restoring databases or touching hosted migrations.
