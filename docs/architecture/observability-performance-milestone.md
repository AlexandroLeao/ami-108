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
Keep it in place until an independent block has been configured and verified
for this branch. Then remove the guard in a reviewed update and rerun CI on
the exact final tree. The existing Production deployment at preparation was
`dpl_HjXN2cmXWPZeD3gxQLUw9F3DxGoX` (READY, Git ref `main`, base SHA above).

After approval, squash merge the guard-free candidate for a one-commit Git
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
