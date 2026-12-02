# Observability and performance milestone

This checkpoint consolidates AMI-01 through AMI-05 for review. The five
original PRs remain historical review sources until integration is verified
on `main`. AMI-06 remains outside this milestone.

## Source revisions

The branch starts at `c7b523f45fb710e443aa9a6520dfb025d546dc79`.
The cherry-picks carry the full source revision in each commit message.

| Change | Original | Consolidated |
| --- | --- | --- |
| Logging | `6c26745` | `f7bf003` |
| Logging acceptance | `f1f7170` | `bf2ce6c` |
| Tracing | `e9d5cf9` | `0e72cfb` |
| Tracing acceptance | `c1209b3` | `8af542a` |
| Metrics | `9870479` | `61074a9` |
| Metrics acceptance | `45259c8` | `7375d3e` |
| Grafana and Tempo | `a184279` | `313be1f` |
| k6 | `149bf0e` | `a56faec` |
| Grafana acceptance and k6 baseline | `9e559d9` | `c73ad25` |

The five stacked review guards were omitted. The AMI-01 documentation
conflict was resolved with the accepted source version. At `c73ad25`,
the only tree differences from `70c95c7` were CI, Vercel configuration
and its test. Application code, locks, Compose, lab code, tests, game
assets and private routing are preserved. Permanent CI keeps main triggers,
offline Grafana, Tempo and k6 checks, and the private-routing assertions.

## Release boundary and rollback

The root Vercel configuration matches the original production settings
before the separate review-branch guard. The review guard disables automatic
Git deployments only for `integration/ami-observability-performance`.
The owner has authorized retaining this exact-branch guard in the final
squash tree. Vercel's documented default for other branches is enabled;
`main` is not matched by the rule. This preserves the review branch's
Preview suppression without a second administrative change. The private
service bindings, entrypoints, assets and rewrites remain unchanged.
Revalidate CI on the exact final candidate. The existing Production deployment at preparation was
`dpl_HjXN2cmXWPZeD3gxQLUw9F3DxGoX` (READY, Git ref `main`, base SHA above).

After approval, squash merge the reviewed candidate for a one-commit Git
revert. Reverting that squash restores the previous code without a database
rollback. This milestone introduces no schema change or migration. Disable
optional tracing by unsetting `AMI_OTLP_PORT` and metrics by unsetting
`AMI_METRICS_TOKEN`. Stop the local lab processes independently.

A push to the production branch can trigger a production deployment.
Before merge, explicitly authorize the automatic deployment or independently
block it in the linked Vercel project. A manual deployment, promotion, or
selection of the previous READY deployment as a Vercel rollback requires
separate authorization. Verify the production deployment and game behavior
separately. Local and CI evidence cover disposable environments.

## Release security review (December 2, 2026)

The [Effect advisory](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
(CVE-2026-121707) affects the pre-existing `effect@3.21.0` through
`@prisma/config@6.19.3`, which pins the version. The first fixed Effect
version is 3.22.1. The API runtime service imports `@prisma/client`;
Prisma CLI is a build/development dependency. Inspection of the upstream
6.19.3 configuration implementation and config loaders found no use of
`Schema.TemplateLiteral`. No player-controlled path to the vulnerable
operation was demonstrated. Actual hosted bundle reachability and a
supported Prisma 6 remediation remain unverified. The upstream Prisma 7
fix is not a verified Prisma 6 update. No untested override or lockfile
change is included. Follow-up: [#119](https://github.com/AlexandroLeao/ami-108/issues/119).

The release review uses the previous consolidated 352-test evidence and
CI, with a new CI gate for this documentation-only update. Local packages
could not be downloaded in the review environment; no fresh dependency
audit or local regression run is claimed. The previously verified Hobby
plan is the financial baseline; administrative billing quota data is not
independently available. Production release is authorized only within
that plan, without a manual deployment, database migration, real model
request or paid provisioning. The FastAPI managed runtime's raw access
logs remain outside the local Docker logging verification.
