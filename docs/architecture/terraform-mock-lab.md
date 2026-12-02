# Terraform mock-only infrastructure design

AMI-09 versions an alternative private EC2 topology, not a deployment.
The root harness in [infra/terraform](../../infra/terraform/main.tf)
uses Terraform Community Edition 1.14.3 and AWS provider 6.25.0.
The module declares one VPC, private subnet, closed security group,
one bounded EC2 instance with encrypted disposable root disk, and a
one-day CloudWatch log group. The AMI identifier is fictional, and
there is no internet gateway, NAT gateway, public address, IAM role or
application bootstrap. This intentionally incomplete topology is not
an AWS-ready installation or a free-tier guarantee.

The root uses dummy credentials and unreachable loopback AWS endpoints.
The test file uses Terraform's official mock provider and plan commands,
with no real provider operation or apply. CI downloads the pinned CLI
and verifies its published SHA-256, initializes the pinned registry
provider with backend disabled, validates the configuration and runs
mock tests with a clean environment. The workflow prints only provider
lock checksums and synthetic mock plans. Provider versions are fixed;
the registry-generated lockfile is retained and read-only initialization is required.
The mock test verifies private addressing, closed rules, bounded
instance type, retention and rejection of disallowed inputs. Actual
AWS permissions, AMI availability, costs and service readiness are not
verified.

Reproduce only in a disposable checkout:
`terraform -chdir=infra/terraform fmt -check -recursive`,
`terraform -chdir=infra/terraform init -backend=false`,
`terraform -chdir=infra/terraform validate`, and
`terraform -chdir=infra/terraform test -verbose`.
Never run a real apply, import, destroy, refresh or real-provider plan.
No remote state or secrets. Local .terraform data, plans and state are
ignored; treat any state as sensitive and discard only lab-owned files.
No resources exist to destroy after a mock plan. A real AWS deployment
requires a separate reviewed configuration and account/cost gate
described in [AMI-08](linux-iam-operations.md); do not repurpose this
harness. Revert the module and CI workflow to remove the lab.

References: [Terraform provider mocking](https://developer.hashicorp.com/terraform/language/tests/mocking),
[CLI release checksums](https://releases.hashicorp.com/terraform/1.14.3/terraform_1.14.3_SHA256SUMS),
[AWS provider release](https://github.com/hashicorp/terraform-provider-aws/releases/tag/v6.25.0).

## Measured verification — December 2, 2026

[Terraform CI 46915925544](https://github.com/AlexandroLeao/ami-108/actions/runs/46915925544)
at `7973ed0` passed formatting, initialization, configuration validation
and all three mock plan tests. Registry initialization reported the
provider signed by HashiCorp. The bounded plan reported five additions,
zero changes and zero destructions; both invalid-input cases were rejected
as expected. The exact generated lockfile was retained from this run,
with its authenticated provider archive checksums. No apply, real AWS
request or persisted root state was performed. Subsequent CI must use
the retained lockfile and validate the final candidate.
