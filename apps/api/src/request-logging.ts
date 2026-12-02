import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { performance } from 'node:perf_hooks';
import { observeApiRequest } from './metrics';
import { finishGameSpan, updateSpanCorrelation, withGameSpan } from './telemetry';

const header = 'x-correlation-id';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const codes = new Set([
  'INVALID_INPUT', 'SESSION_REQUIRED', 'NARRATIVE_VERSION_MISMATCH', 'INVALID_SAVED_STATE',
  'CAPACITY_LIMIT', 'ASSET_UNAVAILABLE', 'COMMAND_CONFLICT', 'STALE_REVISION',
  'ACTION_NOT_ALLOWED', 'NOT_AVAILABLE', 'SERVICE_UNAVAILABLE', 'UNAVAILABLE',
  'TIMEOUT', 'INVALID_OUTPUT', 'BUDGET_EXCEEDED', 'UNAUTHORIZED_CONTEXT',
]);
type Context = { correlationId: string; errorCode?: string };
const context = new AsyncLocalStorage<Context & { response: ServerResponse }>();

function emit(event: 'http.completed' | 'http.aborted' | 'ai.completed', entry: Context,
  start: number, statusCode?: number) {
  try {
    const errorCode = entry.errorCode && codes.has(entry.errorCode) ? entry.errorCode : undefined;
    console.info(JSON.stringify({
      timestamp: new Date().toISOString(), service: 'api', event, correlationId: entry.correlationId,
      severity: (statusCode ?? 0) >= 500 ? 'error' :
        (statusCode ?? 0) >= 400 || errorCode || event === 'http.aborted' ? 'warn' : 'info',
      durationMs: Math.round(performance.now() - start), statusCode, errorCode,
    }));
  } catch {
    // Diagnostics are best-effort.
  }
}

export function logRequest(request: IncomingMessage, response: ServerResponse, next: () => void) {
  const entry = { correlationId: randomUUID(), response };
  const start = performance.now();
  response.setHeader(header, entry.correlationId);
  return withGameSpan(entry.correlationId, request.url?.startsWith('/game/') ?? false, span => {
    response.once('finish', () => {
      finishGameSpan(span, response.statusCode);
      observeApiRequest(request.url, response.statusCode, start);
      emit('http.completed', entry, start, response.statusCode);
    });
    response.once('close', () => {
      if (!response.writableFinished) {
        finishGameSpan(span);
        emit('http.aborted', entry, start);
      }
    });
    context.run(entry, next);
  });
}

// Only the guard that verifies the existing service credential may adopt an ID.
export function adoptCorrelationId(value: unknown) {
  const entry = context.getStore();
  if (!entry || typeof value !== 'string' || value.length !== 36 || !uuid.test(value)) return;
  entry.correlationId = value;
  updateSpanCorrelation(value);
  entry.response.setHeader(header, value);
}

export function recordRequestError(errorCode: string) {
  const entry = context.getStore();
  if (entry) entry.errorCode = errorCode;
}

export function correlationHeaders(): Record<string, string> {
  const entry = context.getStore();
  return entry ? { [header]: entry.correlationId } : {};
}

export function logGeneration(start: number, errorCode?: string) {
  const entry = context.getStore();
  if (entry) emit('ai.completed', { correlationId: entry.correlationId, errorCode }, start);
}

export function logOperational(
  event: 'startup.ready' | 'startup.failed' | 'framework.error' | 'framework.warning',
  severity: 'info' | 'error' | 'warn',
) {
  try {
    const line = JSON.stringify({ timestamp: new Date().toISOString(), service: 'api', event, severity });
    if (severity === 'error') console.error(line);
    else if (severity === 'warn') console.warn(line);
    else console.info(line);
  } catch {
    // Diagnostics are best-effort.
  }
}
