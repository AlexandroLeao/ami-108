# AMI-05 isolated k6 performance lab

## Scope and safety

Grafana k6 2.4.0 is pinned. The official Linux amd64 archive was checked against the release SHA-256 manifest. k6 is AGPL-3.0 and runs locally without cloud extensions or remote write. Use the [official release](https://github.com/grafana/k6/releases/tag/v2.4.0) and [per-VU executor documentation](https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/per-vu-iterations/).

The launcher starts the built Web and API and a real FastAPI process with a synthetic provider. It creates and verifies its own uniquely named Docker container, image identity, loopback port publishing and 128 MiB PostgreSQL tmpfs. Each profile receives a new database with no application tables before the existing five migrations. The launcher generates credentials and passes allowlisted environment variables to child processes. It uses no hosted configuration or user-supplied database URI. The NestJS listener is constrained to loopback by a lab-only Node preload. FastAPI and the Web listen on loopback. A readiness probe runs outside k6.

The k6 client constructs requests from the exact origin `http://127.0.0.1:3000` and a fixed operation map. Redirects are disabled both globally and per request. The offline guard rejects hosted URLs, alternate addresses, credentials and unsupported operations without requesting them. VU and metric labels contain no individual identifiers. The private work directory can contain synthetic service logs; publish only aggregate summaries and verification results.

## Workload and gates

The plan uses the closed-model `per-vu-iterations` executor. A VU can run its next iteration only after the previous one completes. Throughput is measured rather than set as an arrival rate. Requests, iterations and VUs are distinct. Each profile starts new backend processes and a fresh database. The first route calls can include cold-path overhead.

| Profile | VUs | Iterations/VU | Workload |
| --- | ---: | ---: | --- |
| smoke | 1 | 1 | Create, read, apply one command, read |
| basic | 1 | 6 | Create and three reads |
| flow1, flow2, flow5 | 1, 2, 5 | 4 | Create, four state-authorized commands and two reads |
| replay | 2 | 1 | Advance to consultation, concurrently resubmit one command per session |
| ai | 1 | 1 | Advance to consultation with a 40 ms simulated provider |
| timeout | 1 | 1 | Same flow with 4 s simulated delay and the application's existing deadline |
| observed | 2 | 4 | Same traffic as flow2 with local Prometheus and OTLP receiver |
| offline | 1 | 1 | Smoke with metrics enabled, no scraper and unavailable OTLP receiver |

Each case is limited to 5 VUs, 25 seconds, 20 sessions, 190 HTTP requests, and four effective mock attempts. The complete plan allows up to 52 sessions, 690 load requests, eight effective mock attempts and 205 seconds of k6 traffic windows. The exact plan limits are enforced in the profiles, executor and offline guard. The provider has an independent attempt budget. The consultation path has at most 90 setup advances per iteration. The initial free disk gate is 640 MiB; the active load guard stops below 120 MiB or above 6 GiB of cgroup consumption. k6 uses one Go scheduler thread and a soft 96 MiB Go memory target. The measured CPU and memory include the colocated test and application processes.

Require 100% functional checks, zero unexpected HTTP failures, exact completed iteration counts and passing PostgreSQL invariants before progressing. Healthy cases use a 750 ms HTTP p95 guard chosen to detect local slowdown well before network deadlines. The consult request also has a 1.2 s maximum in healthy cases. The deliberate timeout profile is separate, with 4 s overall p95 and 6 s maximum for the consult. These are lab gates. Health probes are outside the workload. Summary trends include mean, median, p90, p95 and max; p99 is omitted because per-profile samples are too sparse. An iteration-completion counter and fixed-workload request/receipt counts protect against JavaScript exceptions that might otherwise leave a successful runner exit.

The database check verifies that each session's state revision agrees with exactly one receipt per revision and that no pending generation, invalid outcome or public budget use remains. It verifies one consultation slot and the expected energy after consultation, and reconciles generation receipts with the actual simulated attempt count. Mock timeouts are validated separately. No hosted endpoints are used. The observed profile compares aggregate HTTP metrics with k6 and joins API log correlation IDs with captured spans without exporting raw telemetry. Grafana and Tempo remain off for this load run to preserve disk; the existing local OTLP receiver supplies trace evidence.

## Measured baseline

On December 2, 2026, the full plan ran on implementation commit `149bf0ec461d6ecbe8af610d0cc2e828ed53067a`, Node 22.23.5, pnpm 10.15.1, Python 3.12.14 and PostgreSQL 17.12. The generator and application shared two CPU equivalents and an 8 GiB cgroup. The table shows end-to-end k6 timings in milliseconds. Every case had zero unexpected HTTP failures, 100% checks and exit code zero.

| Profile | VUs | Iterations | Requests | Requests/s | Mean | p50 | p90 | p95 | Max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| smoke | 1 | 1 | 4 | 38.72 | 24.70 | 22.91 | 34.63 | 36.99 | 39.35 |
| basic | 1 | 6 | 24 | 20.29 | 10.77 | 9.59 | 12.76 | 18.00 | 37.23 |
| flow1 | 1 | 4 | 28 | 25.00 | 18.02 | 17.42 | 26.91 | 32.09 | 43.35 |
| flow2 | 2 | 8 | 56 | 46.89 | 20.21 | 15.31 | 36.52 | 41.40 | 75.95 |
| flow5 | 5 | 20 | 140 | 99.16 | 28.37 | 24.21 | 48.52 | 62.31 | 88.00 |
| replay | 2 | 2 | 184 | 116.87 | 17.61 | 14.01 | 21.94 | 36.25 | 88.34 |
| ai | 1 | 1 | 91 | 71.11 | 13.71 | 10.78 | 18.81 | 23.49 | 73.51 |
| timeout | 1 | 1 | 91 | 14.50 | 68.55 | 11.95 | 19.70 | 26.39 | 2525.11 |
| observed | 2 | 8 | 56 | 51.16 | 17.22 | 14.40 | 27.28 | 32.61 | 61.10 |
| offline | 1 | 1 | 4 | 38.57 | 25.46 | 26.81 | 33.89 | 35.31 | 36.73 |

The replays returned one application and one replay per session. Database checks observed two consultation slots and one debit per session, with four real stub invocations in that profile, including two introductory generations. The healthy inference profile stored two validated results. The timeout profile stored two authored fallbacks with TIMEOUT, with the longest request at 2.53 s. The timeout's aggregate p95 is dominated by the many setup requests; the consultation has its own maximum threshold.

The progression raised p95 from 32.09 to 41.40 to 62.31 ms and increased throughput. No saturation or database bottleneck was established from these short runs. Separate measurements at the same 2-VU load returned 41.40 ms p95 without additional telemetry and 32.61 ms with telemetry. The difference does not establish an instrumentation speedup. The observed run scraped 57 API and one AI HTTP operation, correlated 56 API spans to structured logs, and measured 23.54 ms p95 at the API's Prometheus boundary. The offline case passed without a collector. Relative contributions of server processing, scheduling and database latency remain open.

The run sampled a peak cgroup memory of 2160 MiB, peak k6 RSS of 42868 KiB, and at least 226 MiB free storage during load. Cgroup CPU time across k6 windows was 11.504 s. Private temporary run files consumed about 375 KiB. The measurements include shared local activity. No additional spending was identified.

Three preliminary harness problems were corrected before the complete run. An incorrect UUID API could end an iteration early without a failed exit; explicit completion and request-count checks now catch this. The consultation traversal ceiling was aligned with the existing smoke, and the observed case now waits for real Prometheus readiness and collection instead of a fixed delay. No HTTP latency or error threshold was relaxed.

## Run and rollback

Use Node 22, pnpm 10.15.1, Python 3.12 and the existing locked application build. Pull `postgres:17-alpine` if absent, prepare the locked Python environment and build the application. Obtain the verified k6 binary from the pinned release. For the observed profile, use Prometheus 3.16.0 from [the AMI-03 lab](prometheus-metrics.md#isolated-lab).

```bash
node scripts/performance/check-config.mjs
k6 inspect -e AMI_PERF_PROFILE=smoke scripts/performance/game.k6.js
export AMI_PERF_K6=/absolute/path/to/k6
export AMI_PERF_PROMETHEUS_BIN=/absolute/path/to/prometheus
node scripts/performance/run-lab.mjs smoke
node scripts/performance/run-lab.mjs
```

Use an absolute private `AMI_PERF_OUTPUT` directory if the system temporary directory is unsuitable. A successful run creates a `run.json` and per-profile `summary.json` and `verification.json`. Internal diagnostic logs stay in the private run directory. The launcher stops owned child processes and its ephemeral container on exit. Keep the bundle and sanitized checkpoint, then discard only generated working data. To roll back, revert the AMI-05 implementation on its integration branch and retain the branch Preview guard during review. Application and database schema require no rollback.

## Technical acceptance

On December 2, 2026, the owner accepted AMI-05 for development and review at
`70c95c73ad6d81e3b40efec74663e81168564882`. All ten local profiles met their
thresholds across 52 iterations and 678 requests, with 514 consistent receipts
and zero unexpected HTTP failures. The local lab used synthetic data, a
disposable PostgreSQL instance and a simulated AI provider. Preliminary and
final aggregate measurements remain in the AMI-05 review checkpoint.
[CI 46890570959](https://github.com/AlexandroLeao/ami-108/actions/runs/46890570959)
passed all three jobs and checked the lab configuration offline. It did not
generate load. The results establish neither production capacity nor a SQL
bottleneck. No additional cost was identified. See
[issue #116](https://github.com/AlexandroLeao/ami-108/issues/116),
[draft PR #117](https://github.com/AlexandroLeao/ami-108/pull/117) and the
[milestone checkpoint](observability-performance-milestone.md).
