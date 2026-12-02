# Temporary Kubernetes integration lab

AMI-10 keeps the existing Compose and hosted architecture unchanged.
The [kind workflow](../../.github/workflows/kind-lab.yml) uses a single
temporary cluster on a standard public Actions runner. It builds the
existing Web, API and AI Dockerfiles without secrets or registry pushes.
kind 0.33.0 and Kubernetes 1.35.8 are pinned; the node image uses the
release digest. PostgreSQL 17.12 uses disposable emptyDir storage.
The runner checks memory, disk and CPU before building.

The [dependency manifests](../../infra/kind/dependencies.json) and
[application manifests](../../infra/kind/application.json) declare four
single-replica Deployments and ClusterIP services. ConfigMaps contain
only local service names and disabled generation; a temporary Secret is
created at runtime, not committed. API, Web and AI run with non-root
container security constraints, resource requests/limits and health
probes; the official PostgreSQL entrypoint manages its own user setup.
No public load balancer, ingress, NodePort, external database or model
provider is configured. The Kubernetes API and Web port-forward are
bound to loopback. The ephemeral database is deliberately not durable
across database pod loss; only API replacement is tested.

The [runner](../../scripts/kind-lab/run.sh) refuses non-CI execution,
creates a unique cluster and isolated kubeconfig, verifies local context,
then applies the manifests only there. The [smoke](../../scripts/kind-lab/smoke.py)
checks actual Web-to-API-to-DB/AI readiness, one synthetic session and
locale mutation, idempotent replay, API pod replacement and persistence
of revision and receipt. Image IDs, resources and service types are
reported without session tokens or private payloads. The exact owned
cluster and temporary kubeconfig are removed on exit. No actual player
records or paid infrastructure are involved.

Run via the PR's path-filtered kind workflow; acceptance requires actual
cluster creation, image builds, successful probes, smoke and verified
teardown. Standard CI remains an independent regression gate. Runner
resource usage is not a capacity claim for production; the lab does
not replace the accepted deployment and is not an EKS setup.

Rollback: revert the optional manifests, scripts and workflow. No
production database changes or restoration are required.

Reference: [kind v0.33.0 release](https://github.com/kubernetes-sigs/kind/releases/tag/v0.33.0).

## Image transfer

The runner exports each application image as a single-platform Linux amd64
Docker archive and imports it independently with `kind load image-archive`.
The PostgreSQL archive is saved with the same explicit platform. This avoids
passing the daemon's multi-platform index and attestations to the kind node
when referenced blobs are unavailable. Provenance and SBOM attestations are
disabled only for these disposable application archives. Published builds
and production Dockerfiles are unaffected.

See [Docker Buildx exporters](https://docs.docker.com/build/exporters/) and
[the kind image-loading guide](https://kind.sigs.k8s.io/docs/user/quick-start/#loading-an-image-into-your-cluster).

The corrected image import must pass fresh Kubernetes and regression
checks on the final pull request candidate before integration.

## Service readiness convergence

[Run 46949382663](https://github.com/AlexandroLeao/ami-108/actions/runs/46949382663)
on the earlier candidate `7de05c7` successfully imported the images and
rolled out four Ready pods. The immediate Web-to-API ClusterIP read failed
with ECONNREFUSED. The runner verified cluster removal. A plausible cause
is asynchronous Service routing convergence; it is not established that
this is the only cause. The revised smoke allows up to 30 seconds for the
read-only internal readiness probe before the first mutation and after API
replacement. It requires the complete API/DB/AI readiness response, uses
bounded timeouts, does not retry mutations, and still fails if readiness
never converges. This change does not alter the production code or weaken
the session, replay, persistence or teardown acceptance criteria. Fresh CI
on the exact revised candidate remains required.
