# AMI-108

AMI-108 is an original, noncommercial retrofuturistic web game about memory,
trust and surviving with an AI companion. The complete five-chapter campaign
includes branching decisions, twelve original scene illustrations, persisted
checkpoints and replay, and Brazilian Portuguese and English localization.

[Play AMI-108](https://ami-108.vercel.app/game) ·
[System design](docs/architecture/system-design.md) ·
[Engineering documentation](docs/README.md)

**Content advisory:** Violence, blood, strong language and horror. The 16+
recommendation is editorial and has no official Brazilian classification.

## System architecture

```mermaid
flowchart LR
  Browser["Browser"] -->|HTTPS| Web["Public Next.js facade"]
  Web -->|Private service binding| API["NestJS game authority"]
  API -->|Prisma transactions| DB[("Neon PostgreSQL")]
  API -->|Private service binding| AI["FastAPI"]
  AI -->|Bounded dialogue selection| Groq["Groq"]
```

Next.js serves the interface and same-origin API facade. NestJS authorizes
sessions and artwork and owns game rules, transactional saves and idempotent
commands. FastAPI sends a bounded set of approved dialogue candidates to
Groq. The server validates selections and uses deterministic authored fallback
when inference fails or reaches its budget. Game outcomes remain under NestJS
authority. [API contracts](docs/api/README.md) · [Inference boundaries](docs/ai-rag.md)

## Engineering highlights

- **Production:** Vercel Services hosts Next.js, React and TypeScript, a private
  NestJS API, and a private Python/FastAPI service. Prisma connects the API
  to Neon PostgreSQL. Groq provides constrained inference.
- **Development and quality:** Docker Compose runs the four-service stack.
  GitHub Actions verifies TypeScript and Python, Prisma compatibility,
  documentation and game contracts. A built campaign smoke checks all
  twelve artwork hashes in a disposable environment.
- **Observability:** Structured request logs correlate authenticated internal
  hops. OpenTelemetry and Prometheus are optional lab instrumentation
  disabled on Vercel. Grafana and Tempo support local diagnosis.
  [Observability milestone](docs/architecture/observability-performance-milestone.md)

## Engineering labs

| Experiment | Result |
| --- | --- |
| [k6](docs/architecture/performance-testing.md) | Bounded synthetic load and replay checks verified receipts on disposable PostgreSQL. Local timings do not establish public capacity. |
| [SQL profiling](docs/architecture/sql-profiling.md) | 99 plans, 10,000 sessions and 40,000 receipts supported retaining the existing indexes for the measured queries. The lab observed transaction contention. |
| [Redis](docs/architecture/redis-cache-lab.md) | Direct reads were faster in all six measured conditions across 1,920 reads. The game retained direct PostgreSQL reads. |
| [Infrastructure](docs/architecture/bounded-ai-workflow-lab.md#roadmap-checkpoint) | Linux/Bash checks, offline IAM, mocked Terraform plans and a real disposable kind cluster. External AWS deployment remains deferred. |
| [AI retrieval and workflows](docs/architecture/semantic-retrieval-lab.md) | CPU MiniLM and real pgvector measured retrieval on a small synthetic English fixture. LangChain and LangGraph evaluated response contracts with simulated generation. These labs have no game runtime integration. |

## Getting started

Use a fresh, disposable checkout. The verification toolchain uses Node.js
22 (at least 22.12), pnpm 10.15.1, Python 3.12 and uv. The four-service local
stack uses Docker Engine and the Docker Compose plugin. Follow the
[development guide](docs/development.md#start-a-fresh-disposable-compose-project)
to check ports and storage, configure a new local environment with inference
disabled and start the stack without touching an existing save volume.

## Testing and project status

The December 2 implementation checkpoint passed 352 application tests
(136 Jest, 49 Vitest and 167 Pytest), plus separate contract, infrastructure
and laboratory checks. Two live Groq cases were skipped in standard CI.
The [release readiness matrix](docs/release-readiness-matrix.md) owns the
verified SHA, production evidence and open limitations. See
[QA evidence](docs/release-qa.md), [ADRs](docs/architecture/decisions.md),
and the [documentation index](docs/README.md) for reproduction and operations.

## Authorship and usage rights

The owner authored and approved the narrative, game design and artistic
direction. The twelve accepted illustrations were created with OpenAI
image-generation assistance under the owner's direction. Development and
review also used AI assistance. The game and repository are public for
noncommercial portfolio demonstration. No general license to reproduce,
modify or redistribute the original code or artwork is provided. Third-party
dependencies retain their licenses. [Asset provenance](docs/assets.md)
