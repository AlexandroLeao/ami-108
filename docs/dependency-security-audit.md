# Dependency security audit — AMI-010

## Open advisory as of December 2, 2026

[GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
affects `effect@3.21.0`, pinned by `@prisma/config@6.19.3`. The first fixed
Effect release is 3.22.1. Upstream fixed both configuration and CLI in
[Prisma 7](https://github.com/prisma/orm/pull/31127); no supported Prisma 6
fix was identified. This repository has not applied a remediation. Source
review found no demonstrated path from public player input to the affected
operation; hosted reachability remains unconfirmed. Follow [issue #119](https://github.com/AlexandroLeao/ami-108/issues/119).

## Historical remediation status

The **initial vulnerability table below is a pre-remediation snapshot**. PR #48 subsequently accepted a narrowly scoped `deepmerge-ts` override with exact CI and compatibility checks; the owner-reported locked JS production and full scans at that checkpoint returned **zero known advisory records**, and prior locked Python scans returned none. This does not replace a fresh vulnerability scan or review of container/OS images, package licenses, production ingress, retention or deployment. See [release-readiness and open gates](release-readiness-matrix.md). Do not report the initial high/critical entries as unresolved current findings, or the later zero-known scan as permanent safety certification.

## Pre-publication Git history secret screening — merged, CI accepted

[PR #103](https://github.com/AlexandroLeao/ami-108/pull/103) merged with passing [main CI](https://github.com/AlexandroLeao/ami-108/actions/runs/44935835927). The detector inspected **1,176 reachable text-sized Git blobs with zero matching high-risk patterns** after an exact-blob exception for one synthetic historical fixture. The [CI workflow](../.github/workflows/ci.yml) runs `scripts/test_public_history.py` and `scripts/check_public_history.py` on each PR/push using a full non-shallow Git checkout (`fetch-depth: 0`, `persist-credentials: false`). The scanner inspects reachable text-sized Git blobs across fetched refs, reports only **file/object names and detector types**, and never prints matched credentials or contacts an external verification service. A shallow/incomplete scan fails closed. The independently tested patterns cover common Groq/OpenAI/GitHub/AWS/Stripe token shapes, private-key headers and concrete remote database connection URLs. Local/test fixture credentials are intentionally not treated as incidents.

**Limitations:** this is a small, heuristic safety gate, **not** a full commercial secret scanner or a complete Git security review. It can miss arbitrary credentials, encoded/encrypted values, unattached Git objects, undiscovered branches, LFS content, blobs above 2 MB, attached binary assets or licenses/privacy issues. Its success does not authorize GitHub visibility changes. Before opening the repository, inspect GitHub's official secret-scanning/security alerts where available, review previous commits and original narrative/artwork redistribution rights, ensure any leaked credentials have been revoked, and approve a licensing policy. Do not publish a PR or CI log containing actual secret material when triaging; rotate credentials through their owners.

## Initial observed baseline — before fixes (2026-11-19)

Owner-provided Cloud Shell terminal output at clean main `a27f4dac4ad29ba18c500ad5b64de7d2cd2d4351`, with the existing API image and read-only Python lockfile mounts. Disposable containers; no dependency changes, no database writes or paid resources. All four Compose services remained healthy; 18 GB root free (86% used). The image revision was not independently attested by the scan. Previous backup and two-session preservation were documented in #12; this dependency scan did not recount sessions.

| Scope | Tool | Dependencies reported | Advisory records | Exit |
| --- | --- | ---: | --- | ---: |
| JS production | pnpm 10.15.1 audit --prod | 226 | 1 high | 1 |
| JS full | pnpm 10.15.1 audit | 856 | 2 critical, 1 high, 4 moderate | 1 |
| Python runtime | pip-audit 2.10.1, uv 0.10.0 locked export | 14 | none known | 0 |
| Python all groups | same | 29 | none known | 0 |

JS full contains six unique advisory IDs across seven records (one advisory applies to two package names). Production is a subset, not an eighth finding. Python results cover the pinned exported packages only; no OS/container, secret, license or comprehensive application security certification. pip-audit reported the expected unhashed-export warning.

## Triage and remediation gates

| Advisory | Locked package and path | Severity | Minimum fix reported by scan |
| --- | --- | --- | --- |
| [GHSA-ggr8-5vv4-36mx](https://github.com/advisories/GHSA-ggr8-5vv4-36mx) | deepmerge-ts 7.1.5 via Prisma client/CLI/config | High | 8.0.0 |
| [GHSA-5gmw-xhrv-c9v3](https://github.com/advisories/GHSA-5gmw-xhrv-c9v3) | tinypool 1.1.1 via Vitest | Critical | 2.1.1 |
| [GHSA-85c8-ppgw-ccpr](https://github.com/advisories/GHSA-85c8-ppgw-ccpr) | tinypool 1.1.1 via Vitest | Critical | 2.1.2 |
| [GHSA-82fw-gwwq-j7x9](https://github.com/advisories/GHSA-82fw-gwwq-j7x9) | vitest and @vitest/mocker 3.2.7 | Moderate (two records) | 4.1.11 |
| [GHSA-qxg6-89mg-rqv8](https://github.com/advisories/GHSA-qxg6-89mg-rqv8) | @vitest/mocker 3.2.7 | Moderate | 4.1.12 |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | minimatch 10.2.6 via typescript-eslint/typescript-estree | Moderate | 11.0.1 |

- **Prisma:** matching client and CLI are pinned to 6.19.3. The advisory requires recursive object graphs, not ordinary JSON alone. No direct player-controlled recursive merge has been established; Prisma config/migration tooling and its transitive production resolution remain relevant. Check for a compatible upstream patch first. A major Prisma migration or deepmerge-ts override requires explicit compatibility evidence and separate owner approval; do not alter schema or migration history to silence an audit.
- **Vitest:** web manifest uses `vitest run` as a development dependency; no standalone mocker plugin configuration was found in the inspected web root. The advisory preconditions concern a reachable development server or an upstream prototype-pollution primitive; neither is established in this application. Do not expose test/dev servers or run untrusted code with secrets. Prefer exact Vitest 4.1.12 or a verified compatible patched release, then resolve the lockfile with pnpm and confirm vulnerable tinypool/mocker are removed or fixed. Do not assume a Vitest upgrade alone fixes every advisory.
- **ESLint:** API lint uses typescript-eslint 8.72.2 with TypeScript 5.9.3. minimatch advisory requires attacker-controlled glob patterns at optimization level >= 2. No direct game path is established. Find an upstream compatible release; evaluate Node 22, peer ranges, lint and typecheck. Do not force minimatch 11 across all consumers.
- **Image composition:** infra/node.Dockerfile installs the full workspace and inherits it in both runtime images; development tooling is physically present even though the web command runs Next start and the API runs compiled NestJS after Prisma migrate deploy. A production-only multi-stage packaging proposal must account for Prisma CLI/migrations and generated client, Next assets, and the smoke suite. It is not a substitute for patching CI tooling.
- **No advisory suppression:** no audit ignore, forced update, broad override, manually invented lock integrity, or automatic major upgrade. Findings remain open until a new locked scan and regression review demonstrate remediation or an explicitly approved documented risk decision.

## Read-only candidate discovery

Run the commands from an existing local clone with the current API image; no install, lockfile change, image rebuild, secrets, or database mount. The package metadata registry is external; results may change. The command queries version/engine/dependency/peer metadata only.

```bash
(
  set -euo pipefail
  cd ~/ami-108
  git rev-parse --short HEAD
  image=$(docker inspect --format '{{.Image}}' ami-108-api-1)
  docker run --rm --entrypoint sh -w /app "$image" -ec '
    for pkg in vitest@4.1.12 @vitest/mocker@4.1.12 tinypool@2.1.2 prisma@6 @prisma/client@6 @prisma/config@6 deepmerge-ts@8 typescript-eslint@8 @typescript-eslint/typescript-estree@8 minimatch@11.0.1; do
      printf "\\n=== %s ===\\n" "$pkg"
      pnpm view "$pkg" version engines dependencies peerDependencies --json
    done
  '
  git status --short --branch
)
```

Use exact candidate versions with compatible metadata, not unbounded updates. For each approved remediation PR, generate the lockfile using pnpm 10.15.1 in an isolated checkout, review the entire diff and re-run production/full JS audit. Require frozen install, Prisma generation, all four existing migrations on disposable PostgreSQL, lint/typecheck, API/web/Python tests, build and complete built HTTP smoke with twelve artwork hashes. Keep real saves, environment files and credentials out of CI. Before live application, verify the private backup and owner approval; do not use `docker compose down -v`.

## Related security baseline

PR #44 at `24b0efffe7c0a8f1cad7d076b1ab63ec07baf5f7` passed [CI 44593999454](https://github.com/AlexandroLeao/ami-108/actions/runs/44593999454) (100 API + 41 web + 71 Python = 212 tests; one Python warning; four migrations, lint/types/build, full HTTP campaign and 12 original artwork hashes). It bounds streaming facade bodies to the existing 2048 raw bytes. It does not resolve dependency advisories or slow-client timing. It merged as `2358ef4` after owner authorization. PR #45 merged `3207a88`; PR #46 merged `7ef0bf1`; PR #47 merged `5c95656`.

Production routing and trusted HTTPS origin, rate limits, retention, headers, runtime image minimization, deployment cost/eligibility, accessibility and performance remain separate gates. Local preview is not public production. No changes to narrative, art, UI, game rules, AI, saves or dependencies are made by this record.

## Historical remediation evidence and superseded candidate instructions — November 19

PR #46 exact `ebee88b` passed CI 44596237140 (212 tests, all four migrations and 12 artwork hashes); merged `7ef0bf1`, post-merge CI 44596684200 green. Owner's lockfile-only candidate scan confirmed zero critical/moderate and one high advisory, with tinypool removed, Vitest/mocker 4.1.12 and minimatch 11.0.9. PR #47 exact `1d54f71` passed CI 44596925942 (215 tests, 100 API/44 web/71 Python, four migrations, full built smoke and 12 hashes), merged `5c95656`.

Owner's disposable worktree at `7ef0bf1` resolved a targeted override `@prisma/config@6.19.3>deepmerge-ts: 8.0.2` using pnpm 10.15.1. Both production and full audits returned zero advisory records, exit 0; diff limited to workspace config and lockfile (11 insertions, 5 deletions). All four existing services remained healthy; main checkout stayed at `a27f4da`, 18 GB root free. This is resolution/audit evidence only, not compatibility or deployed runtime evidence.

The override candidate is deliberately scoped to one parent/version, not global. Prisma client and CLI remain pinned to 6.19.3; the schema and migrations must remain identical. At this earlier candidate-review stage, the substitution required frozen install, Prisma generation, schema validation, migration deployment/status on a disposable database, persistence/concurrency tests and a full built campaign smoke. **These steps were subsequently reviewed and merged in PR #48; do not repeat this as a pending merge instruction.** Replace the override only after a verified upstream compatible fix and explicit review. No advisory suppression, live rebuild, paid resources or save changes. The prior Python audit remains unchanged, and OS/container/production security gates remain separate.
