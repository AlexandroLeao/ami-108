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
The initial dedicated job passed; its measured comparison is below. The
standard CI and final candidate still need confirmation before acceptance. Do not add an index,
alter a migration, access the hosted database or introduce Redis before
a demonstrated need and separate approval.

## Measured evidence — December 2, 2026

The [initial CI run](https://github.com/AlexandroLeao/ami-108/actions/runs/46897415001)
at `cc115f8` completed its [SQL profiling job](https://github.com/AlexandroLeao/ami-108/actions/runs/46897415001/job/143517493578)
successfully on PostgreSQL 17.12 (server version number 170012).
The five migration scripts were applied to the empty disposable service.
The logs contain 96 plan measurements across the four phases and three
additional daily-budget conflict plans. No production database was used.

| Query | 200 rows before / after ANALYZE (ms) | 10,000 rows before / after ANALYZE (ms) |
| --- | ---: | ---: |
| Capability lookup | 0.048 / 0.145 | 0.129 / 0.126 |
| Session lock | 0.075 / 0.093 | 0.103 / 0.097 |
| Session by ID | 0.036 / 0.089 | 0.105 / 0.095 |
| Receipt lookup | 0.043 / 0.073 | 0.081 / 0.081 |
| Pending lookup | 0.039 / 0.052 | 0.078 / 0.076 |
| Checkpoint lookup | 0.047 / 0.069 | 0.079 / 0.077 |
| Slot lookup | 0.048 / 0.073 | 0.084 / 0.081 |
| Budget upsert | 0.285 / 0.280 | 0.275 / 0.256 |

Values are medians of three server execution measurements per query and
phase. The conflict-path budget upsert median was 0.258 ms. At 200
sessions after ANALYZE, several lookups switched to sequential scans; at
10,000 sessions, all seven lookup/lock shapes used the existing unique
or primary-key indexes both before and after ANALYZE. The budget upsert
retained its ModifyTable plan. A small synthetic sample and warmed caches
do not establish a latency improvement or production capacity.

The independent-session transaction took 61.576 ms wall time. The
same-session transaction took 230.580 ms including an induced hold;
the runner observed a Lock wait event before releasing the holder.
These values include client/container startup and are not estimates
of the normal application transaction duration.

The final database counts were 10,000 sessions, 40,000 receipts,
10,000 checkpoints, 10,000 slots and 1,000 synthetic pending rows,
with zero receipts exceeding the session revision. Budget sessions
remained one after rollback of the conflict probes. Seven existing
indexes were inventoried. The CI service was removed by the runner.

Decision: retain the current indexes, locking and schema. There is no
measured justification for a new index or a cache of player state.
The lab does not test a real Prisma-generated query trace or the shared
daily counter under concurrent admission attempts; those remain
potential follow-ups only if evidence warrants them.

## Rollback

Remove the isolated CI job and profiling files through a reviewed revert.
The service container is disposable and uses no saved application data.
There is no production schema change or database restoration procedure.
