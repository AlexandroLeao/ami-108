#!/usr/bin/env python3
"""Bounded SQL-only profiling in a dedicated GitHub Actions Postgres service."""
import json
import os
import re
import select
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = (
    "20261116000000_initial",
    "20261116173000_chapter_one_sessions",
    "20261117130000_dog_checkpoint_slots",
    "20261117160000_pending_generation",
    "20261121190000_public_daily_usage",
)
DB = "ami_profile"
CID = os.environ.get("AMI_PROFILE_CONTAINER", "")
if os.environ.get("GITHUB_ACTIONS") != "true" or not re.fullmatch(r"[a-f0-9]{64}", CID):
    raise SystemExit("Refusing: expected the dedicated Actions service container ID")
info = json.loads(subprocess.check_output(["docker", "inspect", CID], timeout=10))[0]
env = set(info["Config"]["Env"])
if (
    info["Id"] != CID
    or info["Config"]["Image"] != "postgres:17-alpine"
    or not info["State"]["Running"]
    or not {"POSTGRES_DB=" + DB, "POSTGRES_USER=" + DB}.issubset(env)
    or info["HostConfig"].get("PortBindings")
    or info["HostConfig"].get("NetworkMode") == "host"
    or any(m["Type"] == "bind" for m in info.get("Mounts", []))
):
    raise SystemExit("Refusing: service identity or isolation mismatch")

def command(app="ami-profile"):
    return ["docker", "exec", "-i", "-e", "PGAPPNAME=" + app,
            "-e", "PGOPTIONS=-c statement_timeout=8000 -c lock_timeout=4000 -c idle_in_transaction_session_timeout=10000",
            CID, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1",
            "-h", "/var/run/postgresql", "-U", DB, "-d", DB]

def sql(text, app="ami-profile"):
    result = subprocess.run(command(app), input=text, text=True,
                            capture_output=True, timeout=15)
    if result.returncode:
        raise RuntimeError("Profiling SQL failed: " + result.stderr[:1200])
    return result.stdout.strip()

identity = sql("SELECT current_database() || '|' || current_user || '|' || "
               "(inet_server_addr() IS NULL)::text || '|' || current_setting('server_version_num');")
if not re.fullmatch(r"ami_profile\|ami_profile\|true\|17[0-9]{4}", identity):
    raise SystemExit("Refusing: database identity or PostgreSQL major mismatch")
if sql("SELECT count(*) FROM pg_tables WHERE schemaname='public';") != "0":
    raise SystemExit("Refusing: profiling database is not empty")
folder = ROOT / "apps/api/prisma/migrations"
if sorted(p.parent.name for p in folder.glob("*/migration.sql")) != list(MIGRATIONS):
    raise SystemExit("Migration inventory changed; review profiling fixture")
for name in MIGRATIONS:
    sql("BEGIN;\n" + (folder / name / "migration.sql").read_text() + "\nCOMMIT;")
print(json.dumps({"database_identity": identity, "migrations": list(MIGRATIONS)}), flush=True)

# Synthetic rows are not valid narrative states and are never exposed to the game.
def seed(first, last):
    assert 1 <= first <= last <= 10000
    sql(f"""
BEGIN;
INSERT INTO "GameSession" ("id","updatedAt","tokenDigest","narrativeVersion","state","revision","expiresAt")
SELECT md5('profile-session-'||i)::uuid, now(), md5('profile-token-'||i),
       'synthetic', '{{"synthetic":true}}'::jsonb, 4, now()+interval '1 day'
FROM generate_series({first},{last}) i;
INSERT INTO "GameCommandReceipt" ("sessionId","commandId","requestDigest","appliedRevision")
SELECT md5('profile-session-'||i)::uuid, md5('profile-command-'||i||'-'||j)::uuid,
       md5('profile-receipt-'||i||'-'||j), j
FROM generate_series({first},{last}) i CROSS JOIN generate_series(1,4) j;
INSERT INTO "GameCheckpoint" ("sessionId","checkpointId","snapshot")
SELECT md5('profile-session-'||i)::uuid,'CP-DOG','{{"synthetic":true}}'::jsonb
FROM generate_series({first},{last}) i;
INSERT INTO "GameConsultationSlot" ("sessionId","encounterId","slotIndex","category","localizedText","recipe")
SELECT md5('profile-session-'||i)::uuid,'DOG',1,'CORRECT','{{"synthetic":true}}'::jsonb,false
FROM generate_series({first},{last}) i;
INSERT INTO "GamePendingGeneration" ("sessionId","commandId","requestDigest","nextState","request","deadlineAt")
SELECT md5('profile-session-'||i)::uuid,md5('profile-pending-'||i)::uuid,
       md5('profile-pending-digest-'||i),'{{"synthetic":true}}'::jsonb,
       '{{"synthetic":true}}'::jsonb,now()+interval '1 minute'
FROM generate_series({first},{last}) i WHERE i % 10=0;
COMMIT;
""")

sid = "md5('profile-session-10')::uuid"
other = "md5('profile-session-11')::uuid"
queries = {
    "capability_lookup": 'SELECT * FROM "GameSession" WHERE "tokenDigest"=md5(\'profile-token-10\')',
    "session_lock": 'SELECT "id" FROM "GameSession" WHERE "tokenDigest"=md5(\'profile-token-10\') FOR UPDATE',
    "session_by_id": f'SELECT * FROM "GameSession" WHERE "id"={sid}',
    "receipt_lookup": f'SELECT * FROM "GameCommandReceipt" WHERE "sessionId"={sid} AND "commandId"=md5(\'profile-command-10-4\')::uuid',
    "pending_lookup": f'SELECT * FROM "GamePendingGeneration" WHERE "sessionId"={sid}',
    "checkpoint_lookup": f'SELECT * FROM "GameCheckpoint" WHERE "sessionId"={sid} AND "checkpointId"=\'CP-DOG\'',
    "slot_lookup": f'SELECT * FROM "GameConsultationSlot" WHERE "sessionId"={sid} AND "encounterId"=\'DOG\' AND "slotIndex"=1',
    "budget_upsert": """INSERT INTO "PublicDailyUsage" ("day","sessions","modelRequests")
VALUES ((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date,1,0)
ON CONFLICT ("day") DO UPDATE SET "sessions"="PublicDailyUsage"."sessions"+1
WHERE "PublicDailyUsage"."sessions"<50 RETURNING "day" """,
}

def summarize(node):
    fields = ("Node Type", "Relation Name", "Index Name", "Actual Rows",
              "Actual Loops", "Actual Total Time", "Plan Rows",
              "Shared Hit Blocks", "Shared Read Blocks")
    return {**{k: node[k] for k in fields if k in node},
            "children": [summarize(n) for n in node.get("Plans", [])]}

def capture(label):
    for name, query in queries.items():
        for trial in range(1, 4):
            # Roll back both row locks and the budget write.
            raw = sql("BEGIN; EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + query + "; ROLLBACK;")
            plan = json.loads(raw)[0]
            print(json.dumps({"dataset": label, "query": name, "trial": trial,
                              "planning_ms": plan["Planning Time"],
                              "execution_ms": plan["Execution Time"],
                              "plan": summarize(plan["Plan"])}), flush=True)

seed(1, 200)
capture("200_before_analyze")
sql("ANALYZE;")
capture("200_after_analyze")
seed(201, 10000)
capture("10000_before_analyze")
sql("ANALYZE;")
capture("10000_after_analyze")
# Make the budget conflict path measurable, not just the insert branch.
sql("""INSERT INTO "PublicDailyUsage" VALUES
((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date,1,0);""")
for trial in range(1, 4):
    plan = json.loads(sql("BEGIN; EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " +
                          queries["budget_upsert"] + "; ROLLBACK;"))[0]
    print(json.dumps({"dataset": "10000_budget_conflict", "trial": trial,
                      "execution_ms": plan["Execution Time"], "plan": summarize(plan["Plan"])}), flush=True)

# Observe a real wait event, then release the holder. The independent session
# control must complete while the holder still owns the first session's lock.
holder = subprocess.Popen(command("ami-profile-holder"), stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=0)
waiter = None
try:
    holder.stdin.write(('BEGIN;\nSELECT "id" FROM "GameSession" WHERE "id"=' +
                        sid + ' FOR UPDATE;\n\\echo PROFILE_LOCKED\n').encode())
    holder.stdin.flush()
    deadline = time.monotonic() + 5
    seen = b""
    while b"PROFILE_LOCKED\n" not in seen and time.monotonic() < deadline:
        ready, _, _ = select.select([holder.stdout], [], [], 0.2)
        if ready:
            seen += os.read(holder.stdout.fileno(), 4096)
    if b"PROFILE_LOCKED\n" not in seen:
        raise RuntimeError("Holder did not acquire lock")
    start = time.perf_counter()
    control = sql('BEGIN; SELECT count(*) FROM (SELECT "id" FROM "GameSession" WHERE "id"=' +
                  other + ' FOR UPDATE) q; ROLLBACK;', "ami-profile-control")
    control_ms = (time.perf_counter() - start) * 1000
    assert control == "1"
    start = time.perf_counter()
    waiter = subprocess.Popen(command("ami-profile-waiter"), stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    waiter.stdin.write(('BEGIN; SELECT count(*) FROM (SELECT "id" FROM "GameSession" WHERE "id"=' +
                        sid + ' FOR UPDATE) q; ROLLBACK;').encode())
    waiter.stdin.close()
    waiter.stdin = None
    deadline = time.monotonic() + 2
    observed = False
    while time.monotonic() < deadline:
        if sql("SELECT count(*) FROM pg_stat_activity WHERE application_name='ami-profile-waiter' AND wait_event_type='Lock';") == "1":
            observed = True
            break
        time.sleep(0.05)
    if not observed:
        raise RuntimeError("Expected same-session lock wait not observed")
    time.sleep(0.15)
    holder.stdin.write(b"ROLLBACK;\n\\q\n")
    holder.stdin.flush()
    out, _ = waiter.communicate(timeout=5)
    assert waiter.returncode == 0 and out.strip() == b"1"
    assert holder.wait(timeout=5) == 0
    print(json.dumps({"contention": {"lock_wait_observed": observed,
                      "independent_transaction_wall_ms": round(control_ms, 3),
                      "same_session_transaction_wall_ms": round((time.perf_counter()-start)*1000, 3),
                      "includes_process_overhead": True}}), flush=True)
finally:
    for proc in (waiter, holder):
        if proc is not None and proc.poll() is None:
            proc.kill()
            proc.wait(timeout=5)

counts = json.loads(sql("""
SELECT json_build_object(
  'sessions',(SELECT count(*) FROM "GameSession"),
  'receipts',(SELECT count(*) FROM "GameCommandReceipt"),
  'checkpoints',(SELECT count(*) FROM "GameCheckpoint"),
  'slots',(SELECT count(*) FROM "GameConsultationSlot"),
  'pending',(SELECT count(*) FROM "GamePendingGeneration"),
  'invalid_receipts',(SELECT count(*) FROM "GameCommandReceipt" r JOIN "GameSession" s ON r."sessionId"=s.id WHERE r."appliedRevision">s.revision),
  'budget_sessions',(SELECT sessions FROM "PublicDailyUsage"));
"""))
assert counts == {"sessions": 10000, "receipts": 40000, "checkpoints": 10000,
                  "slots": 10000, "pending": 1000, "invalid_receipts": 0, "budget_sessions": 1}, counts
indexes = json.loads(sql("""SELECT json_agg(json_build_object('table',tablename,'name',indexname,'definition',indexdef) ORDER BY tablename,indexname)
FROM pg_indexes WHERE schemaname='public';"""))
print(json.dumps({"integrity": counts, "existing_indexes": indexes, "status": "passed"}), flush=True)
