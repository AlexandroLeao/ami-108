# AMI-01 request logging

**Status:** Technically accepted by the owner on December 1, 2026, for development and review. PR #109 remains draft. Base revision `c7b523f45fb710e443aa9a6520dfb025d546dc79`.

## Request flow and trust

The Web proxy rejects upstream redirects before following them. The Next.js game facade ignores the browser's correlation header and generates a UUID v4 for every HTTP attempt, including rejections. It sends and returns `X-Correlation-ID`. NestJS creates a local ID before routing. The game guard adopts the facade's ID only when the existing internal service token matches. In local preview, the token remains optional for gameplay. Set a synthetic `AMI_API_INTERNAL_TOKEN` on both Web and API to exercise trusted propagation in an isolated environment.

NestJS uses asynchronous request context to attach the ID to its FastAPI request. FastAPI accepts one canonical UUID v4 only after validating the existing bearer credential. It uses a local ID for absent, invalid, duplicate or untrusted headers. Correlation has no authorization effect. FastAPI never forwards the ID to model providers.

A reissued command keeps its original `commandId` for receipt lookup and gets a fresh correlation ID. The existing generation body `requestId` and error response bodies retain their original contracts. No log data is stored in PostgreSQL.

## Log fields and runtime boundaries

Each event is a single JSON line. Required fields are `timestamp` (UTC), `service`, `severity`, `event`, `correlationId` and `durationMs`. Terminal HTTP events carry `statusCode`. Outcome codes are allowlisted. A Web event measures until the facade has a response to return, an API HTTP event measures until the socket response finishes, and an AI event measures until the generation response is ready. An aborted API response has its own event and no status.

Log only explicit fields. Raw URLs, headers, bodies, prompts, model text, stack traces, session identifiers and command IDs do not enter these events. A sink exception does not interrupt the request. The NestJS entry point uses a logger that emits fixed events for framework warnings and errors, plus explicit startup success and failure events. The packaged Uvicorn command disables raw access logs and retains its startup and error logger. Use `--no-access-log` with a manual Uvicorn launch as well. Managed provider and reverse proxy logs are outside this application configuration and need independent review before any hosted acceptance.

## Local verification

Use the Node and Python versions from the manifests and the [development guide](../development.md). Prepare a disposable PostgreSQL 17 database called `ami_test` on loopback. Give it a temporary data directory rather than a saved volume. Configure both database environment variables for that database, and apply the existing migrations only to that database.

```bash
pnpm --filter @ami-108/api exec prisma validate
pnpm db:generate
pnpm --filter @ami-108/api exec prisma migrate deploy
pnpm --filter @ami-108/api exec prisma migrate status
pnpm lint
pnpm typecheck
pnpm test
pnpm build
node scripts/smoke-correlation.mjs
node scripts/smoke-chapter-one.mjs
```

In `services/ai`, run `uv sync --locked`, `uv run --locked ruff check .`, `uv run --locked mypy app tests` and `uv run --locked pytest`. Keep the opt-in live Groq suite disabled. The correlation smoke launches the real FastAPI app with a stub provider on loopback port 18000 and uses Web/API ports 3000/3001. Port 8000 and production services are outside the test. Run smoke scripts sequentially.

The correlation smoke checks the three-service ID, concurrent requests, replays, fallback on timeout, invalid and untrusted ingress, and absence of synthetic private values in captured service output. Separate framework tests inject failing log sinks.

## Local review evidence

On December 1, 2026, the isolated workspace used Node 22.23.5, pnpm 10.15.1, Python 3.12.14 and disposable PostgreSQL 17.12. The baseline passed 346 tests (134 API, 47 Web and 165 Python). The initial implementation passed 349 (135 API, 48 Web and 166 Python). The final code review passed 350 (135 API, 49 Web and 166 Python), lint, type checking, the build, both smoke scripts and the documentation checks. No additional cost was identified. The two opt-in live Groq cases were skipped in both runs. The existing lint and Python deprecation warnings were also present before the change. Next.js generated a local tsconfig adjustment during validation, which was removed from the review diff.

The review induced a NestJS bootstrap failure and verified exit code 1, the sanitized startup failure event and absence of the synthetic marker. A successful startup emitted the ready event. A local Uvicorn request confirmed startup diagnostics remained available and the marked query was absent from access logs.

Captured timeout example from the final two-session correlation smoke. The model stub exceeded the deadline. FastAPI reported a typed fallback with HTTP 200 and the game command completed using the authored fallback.

```jsonl
{"timestamp":"2026-12-01T20:50:43.941Z","service":"web","event":"http.completed","correlationId":"10bd29d5-1d8e-4d67-9e64-d316cb4c032a","severity":"info","durationMs":2519,"statusCode":200}
{"timestamp":"2026-12-01T20:50:43.930Z","service":"api","event":"ai.completed","correlationId":"10bd29d5-1d8e-4d67-9e64-d316cb4c032a","severity":"warn","durationMs":2499,"errorCode":"TIMEOUT"}
{"timestamp":"2026-12-01T20:50:43.940Z","service":"api","event":"http.completed","correlationId":"10bd29d5-1d8e-4d67-9e64-d316cb4c032a","severity":"info","durationMs":2518,"statusCode":200}
{"timestamp":"2026-12-01T20:50:43.952732+00:00","service":"ai","event":"generation.completed","correlationId":"10bd29d5-1d8e-4d67-9e64-d316cb4c032a","severity":"warn","statusCode":200,"durationMs":2499,"errorCode":"TIMEOUT"}
```

## Rollback and continuation

The owner accepted the implementation for development and review on December 1, 2026. The local total was 350 passing tests. [GitHub Actions run 46753869464](https://github.com/AlexandroLeao/ami-108/actions/runs/46753869464) independently passed its Python, TypeScript and history-audit jobs. The three-service correlation smoke was run locally and is outside standard CI. Production was outside this validation. See [issue #108](https://github.com/AlexandroLeao/ami-108/issues/108) and [draft PR #109](https://github.com/AlexandroLeao/ami-108/pull/109).

Revert implementation commit `6c26745a66d7d25e55a8ba81c794f724e6b528d7` on an integration branch if rollback becomes necessary. Keep the Preview guard during review. Re-run the campaign smoke and API contracts on disposable data. Rollback requires no database restoration.

## Branch publication control

The review branch specifies `git.deploymentEnabled` for the exact branch name in the root Vercel configuration. All other branches retain their existing behavior. Treat the setting as an operational change separate from the implementation. Check the project root, installed integrations and Preview behavior before the first push.

Before a future merge, omit the operational commit from the changes merged to `main`. If the review branch must be updated to remove the rule, verify an independent Preview block before pushing that update. Keep the routing test and the matching configuration together.
