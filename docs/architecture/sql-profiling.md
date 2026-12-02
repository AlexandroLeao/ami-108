# SQL profiling and transaction contention

## Scope and source paths

AMI-06 follows the [isolated k6 baseline](performance-testing.md). The short
one-to-five-VU experiments did not establish a database bottleneck. The
current API uses a unique capability digest lookup, a session row lock and
primary/composite keys for receipts, pending generations, checkpoints and
consultation slots. See [session service](../../apps/api/src/game/session.service.ts)
and [daily budget](../../apps/api/src/game/public-daily-budget.ts).
Inference is outside the session-lock transaction. PostgreSQL remains
authoritative for state, receipts and admission limits.

## Reproduction and isolation

The CI SQL profiling job runs the dedicated PostgreSQL 17 Alpine service
without a host port or production secrets. It invokes
[the profiler](../../scripts/sql-profiling/run.py) through the service's
exact container ID. The script rejects an unexpected service identity,
host binding, database/user, server version, populated schema or migration
inventory. It applies the five existing migration files to the empty
disposable schema, not via the production deployment workflow. The
standard TypeScript CI job separately validates Prisma migrations and
application behavior. The profiling service is destroyed by the runner.

The job uses 200 then 10,000 artificial sessions, four receipts per session,
one checkpoint and slot per session, and a pending generation for every
tenth session. The artificial JSON is not a valid campaign state and
never reaches the application. There are no player records or external
requests. Plans are captured three times per query and phase with
`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`. Only selected plan metadata
and aggregate counts are printed. The budget upsert and row lock probes
roll back; the daily-budget conflict path is measured separately.

Before and after `ANALYZE` compare planner statistics under two data
sizes, not a production migration or an asserted speedup. Repeated reads
may warm caches; this is not a controlled cold-cache comparison. The
SQL shapes approximate the Prisma calls with synthetic constants; they
are not a capture of actual production-generated SQL or end-to-end
Prisma transaction timing. A separate pair of connections observes a
same-row lock wait and an independent-row control. Wall time includes
client/container startup overhead. No isolation, lock, or schema change
is proposed on this evidence alone.

## Review gates

The dedicated CI job must emit actual plan metadata, verified row counts,
index inventory, an observed lock wait and successful rollback checks.
Review its logs before accepting AMI-06. The standard CI must also pass
the existing command, receipt and campaign regression coverage.
No measurements are claimed before the run completes. Record the measured
comparison and remaining gaps in the review. Do not add an index,
alter a migration, access the hosted database or introduce Redis before
a demonstrated need and separate approval.

## Rollback

Remove the isolated CI job and profiling files through a reviewed revert.
The service container is disposable and uses no saved application data.
There is no production schema change or database restoration procedure.
