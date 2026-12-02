# AMI-04 Grafana and Tempo lab

## Topology and versions

The lab uses Grafana OSS 12.4.16 and Tempo 2.10.10 (AGPL-3.0), plus the existing Prometheus 3.16.0 (Apache-2.0). Tempo runs as a single binary with local block and WAL storage, so the lab needs neither Kafka nor object storage. Grafana uses the official Linux archive. In the Codex workspace both tested Grafana images exhausted disk during Docker extraction. The official 12.4.16 archive without optional JavaScript source maps fit, and its required assets were verified in Chromium. The normal application and its Compose file are unchanged.

On Linux, Grafana and Prometheus are host processes. Tempo uses Docker host networking so the existing SDK exporters reach its OTLP/HTTP protobuf listener at 127.0.0.1:14318 without relaxing the loopback constraint. Grafana listens on 127.0.0.1:13000, Prometheus on 127.0.0.1:19090, and Tempo query HTTP on 127.0.0.1:3200. Tempo gRPC and memberlist ports also bind loopback. No ports are published. Run only on a trusted host and keep lab access local.

The Tempo WAL and blocks use a disposable 96 MiB tmpfs with one-hour retention and 30-second ingester blocks. Prometheus preserves the AMI-03 configuration and retention. Grafana uses disposable SQLite data, one synthetic administrator, and no anonymous or public dashboards. Cloud migration, reporting, update checks, plugin preinstallation, external snapshots and alerting are disabled. Datasource proxy destinations are limited to the two local backends. CPU and memory settings are in the launcher. Go memory limits are advisory. Rootless Docker in the Codex lab shared the host cgroup despite the requested container limits, so process measurements are used below.

## Provisioned dashboard

`AMI-108 Operations` is provisioned automatically with UID `ami-observability`. Datasource UIDs are `ami-prometheus` and `ami-tempo`. The dashboard provides 14 panels for scrape state and sample count, HTTP volume and rates by service, operation and status class, error fractions, p50 and p95 estimates, client/provider latency and generation outcomes.

Scrape state identifies collection availability. Application readiness is a separate health check. Range rate queries use `$__rate_interval` and account for resets. Error fractions render only when there is observed traffic. Cumulative values can reset when a process restarts. Sparse rate and latency windows can have gaps. Histogram estimates retain `le` and are unsuitable for production capacity claims with the synthetic sample.

From a metric anomaly, use the dashboard link to Grafana Explore, choose AMI Tempo and search with TraceQL, for example `{ span.ami.correlation_id = "<synthetic UUID from a structured log>" }`. Retrieve the trace, inspect the API root and AI client/server spans, then match the correlation UUID in the existing logs. This last join is manual. Individual trace IDs, correlation IDs and command IDs remain outside metric labels. The local OTLP receiver from AMI-02 remains available for isolated payload tests and is not used during the Tempo run.

## Start, verify and stop

Prepare the built Web and API, locked Python environment and disposable PostgreSQL as described in [the AMI-03 lab](prometheus-metrics.md#isolated-lab). Use synthetic data and keep real providers disabled. Obtain Prometheus and promtool 3.16.0 as in AMI-03. Use the [Grafana OSS archive](https://grafana.com/grafana/download/12.4.16?edition=oss) and the pinned `grafana/tempo:2.10.10` image.

```bash
docker pull grafana/tempo:2.10.10
umask 077
export AMI_OBSERVABILITY_LAB="$(mktemp -d)"
for name in scrape-token grafana-password; do
  python3 -c 'import secrets; print(secrets.token_urlsafe(32))' > "$AMI_OBSERVABILITY_LAB/$name"
done
export AMI_GRAFANA_HOME=/absolute/path/to/grafana
export AMI_PROMETHEUS_BIN=/absolute/path/to/prometheus
export AMI_PROMTOOL_BIN=/absolute/path/to/promtool
bash scripts/run-observability-lab.sh
```

The launcher validates the pinned binaries, checks the Prometheus configuration, starts its own Tempo container and waits for all three services. In another terminal, use the same private lab directory and disposable test database URL:

```bash
AMI_METRICS_TOKEN="$(cat "$AMI_OBSERVABILITY_LAB/scrape-token")" \
AMI_GRAFANA_PASSWORD="$(cat "$AMI_OBSERVABILITY_LAB/grafana-password")" \
AMI_PROMETHEUS_URL=http://127.0.0.1:19090 \
AMI_GRAFANA_URL=http://127.0.0.1:13000 AMI_OTLP_PORT=14318 \
node scripts/smoke-correlation.mjs
```

The smoke authenticates to Grafana, verifies provisioning, runs all dashboard target queries through Grafana's datasource proxy and retrieves two genuine traces. It asserts the parent chain, the logical result and the correlation ID against the structured logs. Credentials and raw private inputs stay outside the evidence. Stop the launcher with Ctrl-C or SIGTERM. It closes its three processes and removes its disposable Tempo container. Discard the generated lab data only after verification. The regular application starts independently of the lab.

## Observed development evidence

On December 2, 2026, Grafana, Tempo and Prometheus ran together with the built Web, NestJS, FastAPI, disposable PostgreSQL and a simulated provider. The Grafana API verified both provisioned datasources, 14 panels and 15 successful dashboard target queries. Live data included 134 API and four AI HTTP requests, with two targets up, 114 API and 68 AI scrape samples, one validated generation and one timeout fallback. The API and AI HTTP p95 bucket estimates were 26.88 ms and 4.5 s. A follow-up query returned both targets down after the application stopped. The sample reflects controlled lab traffic only.

TraceQL found validated trace `23ed8450871f747167dc27869ca100f8` and timeout trace `3d229b81cfa1e0e1493a537764360fc5` using the UUIDs in synthetic structured logs. The Grafana Tempo proxy returned the three spans for each. The FastAPI spans measured about 0.62 ms and 2.50 s. The Tempo API also returned all three spans of the validated trace with `GET /api/traces/<trace-id>?mode=blocks` after a local block flush. Chromium rendered the dashboard and the timeout waterfall. Authenticated Grafana responses excluded the synthetic private markers and unauthenticated dashboard and datasource requests returned HTTP 401.

The final integrated smoke elapsed 12 seconds on a workspace with two CPU equivalents and an 8 GiB cgroup limit. Sampled workspace memory was about 2.94 GiB. Process peak RSS was about 300,280 kB for Grafana, 110,536 kB for Tempo and 96,456 kB for Prometheus. The process CPU snapshots were 3.66, 0.90 and 0.88 seconds respectively, including time outside the smoke. Grafana data used 1.5 MiB, Prometheus TSDB used 48 KiB and Tempo recorded 51,492 bytes flushed. The disk-low configuration left about 50 MB while all processes were present. No hosted validation or new spending was recorded.

## Rollback

Stop the launcher and unset the metrics and OTLP configuration if enabled for the application. Revert the AMI-04 implementation in its integration branch to remove Grafana/Tempo lab wiring, while preserving the branch-specific Preview guard during review. This requires no database changes. Before future integration, omit branch-only controls after confirming a separate deployment block.

## Technical acceptance

On December 2, 2026, the owner accepted AMI-04 for development and review at `017cfdad7299f674b28cdd3abcf92d03cec25b83`. Grafana provisioned Prometheus and Tempo and returned all 15 queries across 14 panels. Tempo returned genuine distributed traces, including recovery of three spans from a persisted block. Log correlation was manual. Listeners were loopback-only and Grafana was authenticated. CI 46887228174 passed all three jobs and 352 tests. The integrated validation and resource observations were local, and R$ 0 additional cost was identified. [Issue #114](https://github.com/AlexandroLeao/ami-108/issues/114) and [draft PR #115](https://github.com/AlexandroLeao/ami-108/pull/115) hold the acceptance record.

Both latency pairs came from the same integrated evidence capture. The cumulative Prometheus histogram query returned API p95 of 26.875 ms and AI p95 of 4.5 s. The Grafana datasource proxy evaluated the rate-based panel query with a one-minute window and returned 24.588 ms and 4.778 s. Query boundaries and the small sample explain the difference. Neither pair represents hosted latency.
