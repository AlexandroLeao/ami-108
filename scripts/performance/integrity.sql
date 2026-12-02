WITH per_session AS (
  SELECT s.id, s.revision, s.state, count(r."commandId") AS receipts,
    count(DISTINCT r."appliedRevision") AS distinct_revisions,
    coalesce(max(r."appliedRevision"), 0) AS latest
  FROM "GameSession" s
  LEFT JOIN "GameCommandReceipt" r ON r."sessionId" = s.id
  GROUP BY s.id
)
SELECT json_build_object(
  'sessions', (SELECT count(*) FROM per_session),
  'invalidSessions', (SELECT count(*) FROM per_session
    WHERE receipts <> revision OR distinct_revisions <> revision OR latest <> revision
      OR (state->>'revision')::integer IS DISTINCT FROM revision),
  'receipts', (SELECT count(*) FROM "GameCommandReceipt"),
  'consultationSlots', (SELECT count(*) FROM "GameConsultationSlot"),
  'energyTwo', (SELECT count(*) FROM per_session WHERE state->'diagnostics'->>'energy' = '2'),
  'pending', (SELECT count(*) FROM "GamePendingGeneration"),
  'validated', (SELECT count(*) FROM "GameCommandReceipt" WHERE "generationStatus" = 'VALIDATED'),
  'timeouts', (SELECT count(*) FROM "GameCommandReceipt" WHERE "generationReason" = 'TIMEOUT'),
  'unexpectedOutcomes', (SELECT count(*) FROM "GameCommandReceipt"
    WHERE "generationStatus" IS NOT NULL AND "generationStatus" <> 'VALIDATED'
      AND "generationReason" IS DISTINCT FROM 'TIMEOUT'),
  'publicBudgets', (SELECT count(*) FROM "PublicDailyUsage")
);
