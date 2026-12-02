# Linux operations and offline IAM review

## Scope

AMI-08 supplies read-only Linux checks for the existing local Compose
ports and a bounded IAM identity-policy example for a future isolated
AWS lab. It does not activate Cloud Shell or modify the game.

Run `bash scripts/operations/preflight.sh` from a reviewed checkout.
It reports only CPU count, available memory and disk. The 256 MiB/512 MiB
floors are minimum script/lab diagnostics, not sufficient capacity for
the full game. Check cgroup/container limits separately before launching
heavy services. No environment values or configuration contents are read.

With the intended local services already running on the documented
loopback ports, `bash scripts/operations/health.sh` checks fixed Web,
API and AI liveness endpoints. It rejects arguments, bypasses proxies,
does not follow redirects and rejects wrong service identity, bad status
and oversized responses. It never prints bodies or starts services.
This does not establish database readiness, provider availability or
gameplay acceptance. The CI tests run controlled HTTP fixtures.

## IAM policy example and verification

The [example identity policy](../../infra/aws/iam/log-reader.example.json)
uses a fictional account, region and one exact CloudWatch Logs stream.
It permits GetLogEvents on that stream and explicitly denies log group
and stream deletion. No IAM administration, provisioning, write access,
wildcard allow or access keys are included.

The [offline matrix](../../infra/aws/iam/test_policy.py) implements only
exact action/resource matching, implicit deny and explicit-deny precedence
for this restricted identity-policy shape. Unsupported features fail
closed. This is neither AWS's official simulator nor a full IAM evaluator:
conditions, trust policies, SCPs, boundaries, resource policies and
service-specific context are not modeled. Verify the full effective
policy with AWS IAM Access Analyzer and the official policy simulator
before any real attachment.

References: [AWS evaluation logic](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic.html),
[Logs actions and resources](https://docs.aws.amazon.com/service-authorization/latest/reference/list_logs.html),
[official policy simulator](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_testing-policies.html).

## AWS financial gate

Before AMI-11, the owner must independently confirm the actual account
plan, eligibility, remaining credits and expiration date, permitted
services and region. The [AWS Free Tier FAQ](https://aws.amazon.com/free/free-tier-faqs/)
and [plan comparison](https://docs.aws.amazon.com/us_en/awsaccountbilling/latest/aboutv2/free-tier-plans.html)
describe different account plans; a new-customer offer does not prove
this owner's eligibility. A budget alert is not a hard spending cap.
Do not create an account, access keys, role or any resource to inspect
eligibility. Require a resource-by-resource price estimate including
compute, disk, public IP, network, storage and logs; time limit, teardown
commands and post-deletion inventory. No upgrade or paid-only service.
If any cost remains uncertain, use a local simulation and defer deployment.

## Verification and rollback

The CI job executes Bash syntax checks, four operational fixture tests
and three IAM test methods including the ten-case matrix. Review actual
CI results before acceptance. Reverting these isolated files and checks
requires no database restoration or hosted changes.
