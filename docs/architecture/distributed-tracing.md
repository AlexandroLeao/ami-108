# AMI-02 distributed tracing

## Scope and trust model

AMI-02 builds on the technically accepted AMI-01 correlation contract. Next.js remains the same-origin facade. NestJS starts a new root for game HTTP requests and never adopts browser trace headers. An explicit client span propagates W3C `traceparent` to FastAPI. FastAPI accepts the carrier after matching the existing internal credential and discards baggage and tracestate. It creates a generation server span beneath the client span. This keeps browser or Next.js auto-instrumentation out of the current scope.

Use the existing synthetic or server-generated correlation UUID to join logs with the API root and FastAPI span. Each trace has its own ID independent of the correlation UUID and the game command ID. Span names and the outcome are fixed. The only application attributes are `ami.correlation_id`, `http.response.status_code` and `ami.generation.outcome`. Automatic framework, database and model instrumentation are outside this change. Headers other than the trace carrier, request bodies, URLs, player data, model text and exception details are outside spans.

## SDK and export

The API uses the official JavaScript SDK 2.12.1, API 1.9.0 and OTLP protobuf exporter 0.223.2. The latest major line requires Node 22.15 or newer. The selected line preserves compatibility with the project's Node 22.12 minimum. FastAPI uses the official Python SDK and OTLP HTTP exporter 1.45.3 with Python 3.12.

Set `AMI_OTLP_PORT` on both backends to send OTLP/HTTP protobuf to `http://127.0.0.1:<port>/v1/traces`. Without the setting, tracing is disabled. The application also disables it under `VERCEL=1`. There is no remote collector configuration. Tracing stays off when ambient OTLP exporter headers are configured. The JavaScript laboratory configuration also rejects ambient compression settings. The Python transport also disables proxy inheritance and refuses collector redirects. The processors have 128-span queues and batches of at most 32 spans. The exporter has a short timeout and sits outside the HTTP response path. When the exporter or queue fails, telemetry can be lost while game operations continue.

## Reproducible isolated verification

Prepare the built Web and API, locked Python environment and a migrated, disposable PostgreSQL database following [the AMI-01 laboratory setup](request-logging.md#local-verification). Use synthetic credentials and leave the real provider disabled.

From the repository root, run the receiver in a separate terminal and use a fresh capture path. The receiver is a loopback testing tool for synthetic traffic.

```bash
services/ai/.venv/bin/python scripts/otlp-lab-receiver.py 14318 > /tmp/ami02-traces.jsonl
```

Set `AMI_TEST_DATABASE_URL` to the disposable test database and run:

```bash
AMI_OTLP_PORT=14318 AMI_TRACE_CAPTURE=/tmp/ami02-traces.jsonl node scripts/smoke-correlation.mjs
AMI_OTLP_PORT=14319 node scripts/smoke-correlation.mjs
```

Leave port 14319 unused for the second command. The first command verifies span parentage, request isolation, the correlation join and privacy. The second exercises the same game operations with an unreachable exporter. With both telemetry variables unset, the smoke exercises the tracing-disabled path. FastAPI listens on port 18000 in this lab. Run campaign and correlation smokes sequentially.

## Development evidence

On December 1, 2026, the local regression suite passed 135 API tests, 49 Web tests and 166 Python tests. Two opt-in live Groq cases were skipped. TypeScript lint, typecheck, build, Ruff, mypy, and the campaign smoke with 12 image hashes passed. The OTLP smoke passed with a receiver. The correlation smoke also passed with the exporter endpoint unavailable and with tracing disabled. The OTLP exercise used Node 22.23.5, pnpm 10.15.1, Python 3.12.14 and disposable PostgreSQL 17.12. Under a 2-CPU quota and 8 GiB memory limit, the healthy receiver smoke took 4.62 s elapsed and 3.18 s of measured CPU time. Peak sampled cgroup memory was 1.94 GiB and approximately 3.5 GB of workspace storage remained. These are lab observations. The tracing smoke is local and the standard CI suite runs separately.

Sanitized sample from concurrent laboratory traffic, with one successful generation:

```json
{"traceId":"b3ac4dbf036f4f07f09be0807ab46912","correlationId":"482bc2a0-a16e-4f2e-88b7-b3eccbb5dcc3","spans":[{"service":"ami-api","name":"game.request","kind":"SPAN_KIND_SERVER","id":"5f2e9ca23313eb86","parent":null},{"service":"ami-api","name":"ai.generate","kind":"SPAN_KIND_CLIENT","id":"453b700ffa03e79e","parent":"5f2e9ca23313eb86","outcome":"validated"},{"service":"ami-ai","name":"ai.generate","kind":"SPAN_KIND_SERVER","id":"748cf2ed50a6c9ca","parent":"453b700ffa03e79e","outcome":"validated"}]}
```

## Rollback and review

Unset `AMI_OTLP_PORT` to disable export. Revert the AMI-02 implementation commit on its integration branch to remove instrumentation, and keep the branch Preview safeguard during review. Re-run local regression commands in a fresh disposable environment. No database restoration is required. The stacked PR targets the AMI-01 branch. Omit branch-specific operational guards from a future integration into `main` after verifying a separate deployment block.

## Technical acceptance

On December 2, 2026, the owner accepted AMI-02 for development and review at `7ac5c4c20eadd46db78273f2de258078cd06e0bf`. The verified scope includes NestJS and FastAPI spans, authenticated traceparent, correlation UUIDs and bounded local OTLP export with collector failure isolation. Next.js tracing remains deferred. The OTLP smoke was run locally and remains outside standard CI. The 350 local tests and two omitted live Groq cases are separate from [CI 46756356324](https://github.com/AlexandroLeao/ami-108/actions/runs/46756356324), whose three jobs passed. No hosted validation or additional cost was recorded. [Issue #110](https://github.com/AlexandroLeao/ami-108/issues/110) and [draft PR #111](https://github.com/AlexandroLeao/ami-108/pull/111) retain the acceptance record.
