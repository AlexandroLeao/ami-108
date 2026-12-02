# AMI-03 Prometheus metrics

## Design and boundaries

NestJS and FastAPI expose process-local pull metrics using the maintained Prometheus clients for JavaScript and Python. The JavaScript package is `@prometheus-io/client` 0.16.1 (Apache-2.0), the maintained successor to the deprecated `prom-client`. The Python package is `prometheus-client` 0.26.0 (Apache-2.0 and BSD-2-Clause). They support the project's Node 22 and Python 3.12 toolchains. The Prometheus lab uses the official 3.16.0 distribution. This preserves the existing OpenTelemetry trace configuration and avoids a second telemetry pipeline for metrics. The Next.js facade remains unchanged. A future visualization can query the same Prometheus server.

Both backends require a dedicated synthetic `AMI_METRICS_TOKEN` to collect and serve metrics. The endpoint is `GET /internal/metrics`, restricted to loopback and bearer authentication. Neither backend serves metrics under `VERCEL=1`. The facade's allowlist and the Vercel private bindings stay unchanged. Run Uvicorn with `--no-proxy-headers --no-access-log` when launching a manual metrics lab. The synthetic smoke uses a loopback-only FastAPI listener; use a distinct synthetic token and keep the lab closed to other users. The regular game and Compose start without Prometheus or metrics configuration.

Metrics are best-effort, local in-memory operations. Prometheus pulls asynchronously from the application perspective. PostgreSQL does not store telemetry. HTTP errors are aggregated using the histogram count and status class, which avoids a duplicate counter. `up` measures scrape availability. Existing health and readiness operations provide separate application status observations when called.

## Catalogue and bounds

| Metric | Meaning | Labels |
| --- | --- | --- |
| `ami_api_http_request_duration_seconds` | Completed NestJS HTTP response duration, including health and readiness | `operation`, `status_class` |
| `ami_ai_http_request_duration_seconds` | FastAPI response preparation duration, including health and generation | `operation`, `status_class` |
| `ami_api_ai_client_attempts_total` | Actual outgoing NestJS HTTP attempts, including transport failures | `outcome` |
| `ami_api_ai_client_duration_seconds` | Duration of the outgoing call and response validation | `outcome` |
| `ami_ai_generation_results_total` | Validated or fallback results from a parsed generation request, including fallback without a provider call | `outcome` |
| `ami_ai_provider_attempts_total` | Actual FastAPI provider invocations | `outcome` |
| `ami_ai_provider_duration_seconds` | Provider attempt and output validation duration | `outcome` |

All histograms use seconds and boundaries 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5 and 10 plus infinity. Status classes are 1xx through 5xx and `other`. API operation labels are `session`, `view`, `commands`, `locale`, `asset`, `health`, `ready` and `other`. AI labels are `generate`, `health` and `other`. Unrecognized paths collapse to `other`.

Outcomes are `validated`, `unavailable`, `timeout`, `invalid_output`, `budget_exceeded`, `unauthorized_context` and `other`, plus API-only `communication`. No caller identifiers, exception text, arbitrary routes, payloads or model details are recorded. The label Cartesian product bounds API HTTP histograms to 48 groups and AI HTTP histograms to 18 groups. API generation metrics have at most eight groups per family and AI has at most seven. Recognized command replay is a new HTTP request but does not add an AI attempt. Client and provider counts describe separate boundaries and should be queried separately.

## Isolated lab

Use a built Web and API, locked Python environment and disposable PostgreSQL, as described in [the request logging lab](request-logging.md#local-verification). Use Prometheus and promtool 3.16.0 from the official distribution or copy the binaries from the pinned `prom/prometheus:v3.16.0` image. The application smoke launches all three services with its simulated provider. Leave all real providers disabled and configure `AMI_TEST_DATABASE_URL` only for the disposable database.

```bash
umask 077
lab=$(mktemp -d)
cp infra/prometheus/prometheus.yml "$lab/prometheus.yml"
python3 -c 'import secrets; print(secrets.token_urlsafe(32))' > "$lab/scrape-token"
promtool check config "$lab/prometheus.yml"
GOMAXPROCS=1 GOMEMLIMIT=160MiB prometheus \
  --config.file="$lab/prometheus.yml" --storage.tsdb.path="$lab/tsdb" \
  --web.listen-address=127.0.0.1:19090 &
prometheus_pid=$!
```

After the receiver is ready:

```bash
AMI_METRICS_TOKEN="$(cat "$lab/scrape-token")" \
  AMI_PROMETHEUS_URL=http://127.0.0.1:19090 node scripts/smoke-correlation.mjs
kill "$prometheus_pid"
```

Run again with only the synthetic metrics token to check the application without a scraper. Run with neither setting for the disabled case. The same smoke supports the [OTLP receiver](distributed-tracing.md#reproducible-isolated-verification) alongside Prometheus. Run smokes sequentially. Stop the application and Prometheus processes before discarding the temporary data. The default lab uses two-second scrapes with one-second timeouts and explicit sample limits. TSDB retention is one hour and 64 MB of blocks. WAL and head data can use extra space during the lab. The Go memory limit is advisory.

## Observed development evidence

On December 2, 2026, local regression passed 136 Jest, 49 Vitest and 167 Pytest tests. Two opt-in live Groq tests were skipped. Lint, typecheck, build, Ruff, mypy, documentation checks, and the campaign smoke with all 12 image hashes passed. The Go Prometheus process used 0.27 CPU seconds, a sampled peak RSS of 99,176 kB and 40 KiB of TSDB space over eight seconds of observed collection. The workspace provided two CPU equivalents and an 8 GiB cgroup limit. These are lab measurements, with R$ 0 additional cost identified.

| Observed query | API | AI |
| --- | ---: | ---: |
| HTTP histogram count by job | 134 | 4 |
| Fraction of 4xx or 5xx responses | 2.99% | 0% |
| HTTP p50 bucket estimate | 9.24 ms | 3.33 ms |
| HTTP p95 bucket estimate | 26.5 ms | 4.5 s |
| Scrape samples at observation | 114 | 68 |
| `up` during smoke / after shutdown | 1 / 0 | 1 / 0 |

The two synthetic consultations yielded two actual provider attempts, one validated result, one timeout and one fallback. Replaying both commands did not add attempts. The rollout smoke passed with both OTLP and Prometheus active, with collection absent and the OTLP exporter endpoint unavailable, and with metrics disabled. Unsupported and unauthenticated scrape requests, non-loopback access and hosted-mode configuration were covered by tests. Prometheus and OTLP smoke checks were local. Focused metrics unit tests run with the standard suites.

## Queries and rollback

The smoke queries the live Prometheus HTTP API for request volume, HTTP error fraction, p50 and p95, fallback and timeout counts, target health and scrape sample counts. The expressions live in `scripts/check-prometheus-smoke.mjs`. Count ratios are cumulative process observations. For steady traffic, use the same aggregation on `rate(metric[5m])`; confirm sufficient samples and account for counter resets. Histograms provide bucket estimates. Low sample counts are unsuitable for a production capacity claim.

Unset `AMI_METRICS_TOKEN` on both backends and stop the lab Prometheus process. Revert the implementation on its integration branch to remove the exported metrics. Preserve the review branch's separate Preview safeguard. No database rollback is needed.

## Technical acceptance

On December 2, 2026, the owner accepted AMI-03 for development and review at `69312169300c10c1f162d6da33f179c62a6b210a`. The accepted scope includes bounded metrics, private authenticated scrapes, real PromQL and idempotent replay counters. The 352 local tests and local observability smoke are separate from [CI 46883792196](https://github.com/AlexandroLeao/ami-108/actions/runs/46883792196), where all three standard jobs passed. Hosted validation was outside the acceptance and no additional cost was identified. [Issue #112](https://github.com/AlexandroLeao/ami-108/issues/112) and [draft PR #113](https://github.com/AlexandroLeao/ami-108/pull/113) retain the approval.
