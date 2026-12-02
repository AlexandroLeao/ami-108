# AMI-108 — Release readiness

**Status verified December 2, 2026.** The five-chapter portfolio game is public. AMI-01 through AMI-10 and AMI-12 through AMI-14 are integrated. AMI-11 external deployment remains deferred. The [roadmap checkpoint](architecture/bounded-ai-workflow-lab.md#roadmap-checkpoint) indexes each engineering area and its evidence.

| Concern | Verified status | Scope |
| --- | --- | --- |
| Original public launch | November 21, 2026. [Release commit `05acde1`](https://github.com/AlexandroLeao/ami-108/commit/05acde1b94879fa0e5987142fec4a3e7490f3888) and [original acceptance](release-readiness-history.md#november-21-portfolio-release-checkpoint) | Owner-approved five chapters, bilingual saved gameplay and bounded Groq inference. This acceptance is historical. |
| Latest verified implementation release | Squash merge [`1fc10e1`](https://github.com/AlexandroLeao/ami-108/commit/1fc10e10674796025091374c184d60ba148bb0b2) on December 2. [Production deployment](https://vercel.com/alexandroleaos-projects/ami-108/DNqBb2PcfaXKo3UWL42BesMdxC7a) READY at the same SHA. | The final AI stages are isolated laboratories. Their merge did not connect them to the deployed game. |
| Automated verification | [Standard CI](https://github.com/AlexandroLeao/ami-108/actions/runs/46955433937) and [retrieval CI](https://github.com/AlexandroLeao/ami-108/actions/runs/46955434260) passed on the implementation SHA. | 352 application tests passed (136 Jest, 49 Vitest, 167 Pytest); two live Groq cases skipped. Five existing migrations applied to disposable PostgreSQL. Campaign smoke verified all 12 artwork hashes. Lab tests are separate. |
| Public smoke | Menu and `/health` returned HTTP 200 after the December 2 release. [Recorded evidence](https://github.com/AlexandroLeao/ami-108/pull/136#issuecomment-7356702348) | No production sessions, inference calls or full campaign checks were part of this smoke. |
| Frozen Cloud Shell | Owner-approved `14ea583a83c7c1473bc94f3b1d515a8497827ac3`. At the last verified pause, four services were stopped, generation was disabled and Ollama was absent on the replacement VM. | Separate from public `main`. Use the [preservation runbook](cloud-shell-pause-resume.md) before touching the environment. |
| Latest known private backup | November 20, 2026 at 15:56:34 UTC. Archive read and checksum passed; seven saved sessions, zero pending generations, four completed migrations in the frozen environment. | Stored in persistent private Cloud Shell home storage. This review did not recheck the file or reopen Cloud Shell. [Dated recovery evidence](release-readiness-history.md#november-21-portfolio-release-checkpoint) |
| Cost | R$ 0 additional cost identified for the roadmap labs. | Existing free-tier and service quotas apply; observed costs are not capacity guarantees. |

## Open items and operating boundaries

- [Issue #119](https://github.com/AlexandroLeao/ami-108/issues/119) tracks the preexisting Prisma/Effect advisory. No supported Prisma 6 remediation was identified at the checkpoint. [Dependency audit](dependency-security-audit.md)
- [Issue #130](https://github.com/AlexandroLeao/ami-108/issues/130) records AMI-11 external AWS deployment as deferred. Offline IAM, mock Terraform and local kind evidence cover their respective laboratory scopes.
- The public portfolio launch closed issues #12–#15 for their recorded scopes. Independent accessibility, abuse and sustained-capacity validation remain outside that acceptance. Private source editorial reconciliation is separate. [Launch evidence](release-readiness-history.md#november-21-portfolio-release-checkpoint)
- The 16+ notice is editorial. No formal `v1.0.0` tag or general redistribution license is recorded. [Classification](release-classification.md) · [Authorship and usage rights](../README.md#authorship-and-usage-rights)

Keep the frozen checkout and backups separate from new development. For a review of source or documentation, use an isolated checkout. Migration, restore, model activation and hosted operations require their own approved scope. See [QA evidence](release-qa.md), [development](development.md) and [production security boundaries](architecture/production-security-gates.md).
