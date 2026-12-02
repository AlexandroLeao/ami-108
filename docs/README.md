# AMI-108 documentation index

**Purpose:** Navigation, ownership and source precedence. **Not** a release certificate, chronological log, deployment approval or database recovery command. For the actual current project state, use the [release-readiness matrix](release-readiness-matrix.md); for the original game overview, see the [root README](../README.md).

The five-chapter campaign is publicly playable, and its source repository is public. The separate Cloud Shell runtime remains paused. The latest verified runtime, backup and release decisions are recorded **only** in [release readiness](release-readiness-matrix.md). Dated QA and rollout documents are evidence, not competing operating instructions.

## Current operating references

| Document | Owns | Boundary |
| --- | --- | --- |
| [Release readiness](release-readiness-matrix.md) | Public release evidence, private development checkpoint and remaining decisions | **Single status source of truth** |
| [Documentation standards](documentation-standards.md) | Writing rules, ownership, evidence, history and PR review gates | **Maintenance policy** |
| [Development guide](development.md) | Dependencies, repository layout, approved local runtime and safe development workflow | No unconditional restore/reinstall |
| [Cloud Shell pause/resume](cloud-shell-pause-resume.md) | Preserve saves, inspect Docker VM, backup verification, safe return and pause | **Operational runbook**; never restore into a nonempty DB |
| [Vercel deployment record](vercel-deployment-preflight.md) | Current hosting topology and dated migration/Preview rollout evidence | Earlier pre-deployment instructions are historical, not actions to rerun |
| [Release QA](release-qa.md) | Dated validation results, regressions and concrete limitations | Historical observations are dated, not fresh certificates |
| [Final QA worksheet](final-qa-acceptance-worksheet.md) | Manual accessibility, security, performance and owner acceptance gates | Checklist, **not** evidence already passed |
| [Hosting assessment](zero-mandatory-cost-hosting-assessment.md) | Dated free-tier research behind the chosen topology | **Historical feasibility assessment**, not current live state |
| [Accessibility and performance](accessibility-performance-qa.md) | Test cases and expected behavior | Plan pending real device/screen-reader checks |
| [Production security gates](architecture/production-security-gates.md) | Implemented ingress controls, migrated usage budgets and remaining security limitations | Production budgets active; WAF enforcement and wider abuse coverage not independently certified |
| [Dependency audit](dependency-security-audit.md) | Dated advisories, prepublication Git history pattern scan and limitations | No perpetual security, rights or secret-history certification |
| [Brazilian game classification](release-classification.md) | Official MJSP/IARC paths, owner procedure and rating-display boundaries | No official classification has been obtained |

## Architecture, contracts and engineering labs

| Document | Owns |
| --- | --- |
| [Requirements](architecture/requirements.md) | Functional scope and traceability |
| [System design](architecture/system-design.md) | Services, boundaries and architecture diagrams |
| [Domain model](architecture/domain-model.md) | Session, checkpoint and persistence invariants |
| [Architecture decisions](architecture/decisions.md) | Accepted technical ADRs |
| [AMI-01 request logging](architecture/request-logging.md) | Correlation, log fields, local verification and rollback |
| [AMI-02 distributed tracing](architecture/distributed-tracing.md) | Trace boundaries, OTLP lab and rollback |
| [AMI-03 Prometheus metrics](architecture/prometheus-metrics.md) | Bounded metrics, isolated scraping, queries and rollback |
| [AMI-04 Grafana and Tempo lab](architecture/grafana-tempo.md) | Provisioned dashboards, integrated traces and rollback |
| [AMI-05 isolated performance lab](architecture/performance-testing.md) | Bounded k6 workload, persistence checks and measured baseline |
| [AMI-06 SQL profiling](architecture/sql-profiling.md) | Disposable query plans, statistics and contention checks |
| [AMI-07 optional Redis lab](architecture/redis-cache-lab.md) | Synthetic cache measurements and adoption decision |
| [AMI-08 Linux and IAM](architecture/linux-iam-operations.md) | Read-only checks, offline policy and financial gate |
| [AMI-09 Terraform mock lab](architecture/terraform-mock-lab.md) | Versioned infrastructure design and plan-only tests |
| [AMI-10 kind lab](architecture/kind-integration-lab.md) | Temporary Kubernetes deployments and integration smoke |
| [AMI-12 semantic retrieval lab](architecture/semantic-retrieval-lab.md) | CPU embeddings, disposable pgvector and retrieval evaluation |
| [AMI-13 LangChain evaluation lab](architecture/grounded-response-lab.md) | Bounded extractive simulation and evidence validation |
| [AMI-14 LangGraph workflow](architecture/bounded-ai-workflow-lab.md) | Explicit state, bounded transitions and roadmap checkpoint |
| [Observability and performance milestone](architecture/observability-performance-milestone.md) | Consolidated integration, verification and rollback |
| [API contracts](api/README.md) | Local wire and endpoint contracts |
| [Narrative engine](narrative-engine.md) | Approved state IDs, transitions and five-chapter behavior |
| [Encounter engine](encounter-engine.md) | DOG/RAT/BOAR rules, categories, energy and immutable slots |
| [Chapter 3 notes](chapter-three.md) | Accepted specific scene implementation and dated provenance |
| [UI design](ui-design.md) | Approved presentation, localization, warning and Extras |
| [Assets](assets.md) | Original scene images and asset workflow |
| [AI/RAG](ai-rag.md) | Server-bounded facts, generation authorization and fallbacks |
| [Optional cloud inference evaluation](cloud-inference-evaluation.md) | Proposed Workers AI connector, privacy/cost gates, local/offline tests and provider-acceptance plan | **Not activated / no deployment** |
| [Groq Free inference evaluation](groq-inference-evaluation.md) | Strict model contract and dated runner/Preview acceptance evidence | Historical qualification; see release readiness for the current deployment |
| [Local AI evaluation](ai-local-evaluation.md) | **Dated** real-model evaluation and activation history |

## Historical and audit references

| Record | Purpose |
| --- | --- |
| [Development history](development-history.md) | Archived older development and setup instructions; **do not rerun** |
| [Cloud Shell pause history](cloud-shell-pause-history.md) | Archived earlier restoration, model installation and pause commands; **not current operations** |
| [Initial VM-return history](release-readiness-history.md) | Completed older six-save return checklist |
| [PR #38 snapshot](history-pr38-snapshot.md) | One preserved dated campaign milestone |
| [Production plan](production-plan.md) | Original seven-day schedule and historical planning assumptions; current release gates live in release readiness |
| [Documentation audit](documentation-audit.md) | Audit scope, cleanup findings and unresolved semantic-source work |

## Private sources, precedence and what the checks mean

The private **Documento Mestre v1.14** (PDF/Markdown) and **Roteiro Interativo v1.12** (PDF) describe the *November 18 Day 3* checkpoint of **4/5 chapters**, before the approved final chapter. Their original authored passages must stay private and unchanged until the owner approves reconciliation. The later **explicitly owner-approved** five-chapter changes and accepted game implementation govern observed runtime behavior; the old files do not authorize new story content. Issue [#14](https://github.com/AlexandroLeao/ami-108/issues/14) is closed for technical documentation. Any later revision of the private canonical sources remains a separate owner decision.

CI checks tracked local links, Markdown headings/fences, basic editorial duplication/ownership rules, ADR completeness and OpenAPI JSON/operation structure, plus obvious tracked private-file names. These checks do **not** validate external URLs, complete schema conformance, private PDF parity, factual historical truth, WCAG, hidden secrets, or public security. Manual review and separate release gates remain required.

Repository engineering rules are in [AGENTS.md](../AGENTS.md); the [documentation policy](documentation-standards.md) defines the next review baseline. Public visibility is already established, but no document grants permission to alter approved gameplay, distribute private materials, incur mandatory costs, delete saves, grant reuse rights or create a `v1.0.0` release without authorization.
