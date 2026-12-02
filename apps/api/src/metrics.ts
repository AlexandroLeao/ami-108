import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { performance } from 'node:perf_hooks';
import { Counter, Histogram, Registry } from '@prometheus-io/client';

const registry = new Registry();
const buckets = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const routes = new Map([
  ['/game/session', 'session'], ['/game/view', 'view'], ['/game/commands', 'commands'],
  ['/game/locale', 'locale'], ['/game/asset', 'asset'], ['/health', 'health'],
  ['/health/ready', 'ready'],
]);
const httpDuration = new Histogram({
  name: 'ami_api_http_request_duration_seconds',
  help: 'Completed API HTTP requests, partitioned by fixed operation and response class.',
  labelNames: ['operation', 'status_class'] as const, buckets, registers: [registry],
});
const aiAttempts = new Counter({
  name: 'ami_api_ai_client_attempts_total', help: 'API HTTP attempts to the AI service by outcome.',
  labelNames: ['outcome'] as const, registers: [registry],
});
const aiDuration = new Histogram({
  name: 'ami_api_ai_client_duration_seconds', help: 'API to AI round-trip duration by outcome.',
  labelNames: ['outcome'] as const, buckets, registers: [registry],
});
const outcomes = new Set([
  'validated', 'communication', 'timeout', 'unavailable', 'invalid_output',
  'budget_exceeded', 'unauthorized_context',
]);

function metricsToken() {
  const token = process.env.AMI_METRICS_TOKEN;
  return process.env.VERCEL !== '1' && token && /^[A-Za-z0-9_-]{32,128}$/.test(token) ? token : undefined;
}

export function observeApiRequest(url: string | undefined, status: number, started: number) {
  if (!metricsToken()) return;
  const route = url?.split('?', 1)[0]?.replace(/\/$/, '') ?? '';
  const operation = routes.get(route) ?? 'other';
  const statusClass = status >= 100 && status < 600 ? `${Math.floor(status / 100)}xx` : 'other';
  try { httpDuration.observe({ operation, status_class: statusClass }, (performance.now() - started) / 1000); }
  catch { /* Metrics are best-effort. */ }
}

export function observeAiAttempt(result: string, started: number) {
  if (!metricsToken()) return;
  const outcome = outcomes.has(result) ? result : 'other';
  try {
    aiAttempts.inc({ outcome });
    aiDuration.observe({ outcome }, (performance.now() - started) / 1000);
  } catch { /* Metrics are best-effort. */ }
}

export function metricsEndpoint(request: IncomingMessage, response: ServerResponse, next: () => void) {
  if (request.method !== 'GET' || request.url !== '/internal/metrics') return next();
  const token = metricsToken();
  const address = request.socket.remoteAddress;
  if (!token || (address !== '127.0.0.1' && address !== '::1' && address !== '::ffff:127.0.0.1')) return next();
  const expected = Buffer.from('Bearer ' + token);
  const supplied = Buffer.from(request.headers.authorization ?? '');
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return next();
  response.setHeader('Cache-Control', 'private, no-store');
  void registry.metrics().then(body => {
    response.setHeader('Content-Type', registry.contentType);
    response.end(body);
  }, () => {
    response.statusCode = 503;
    response.end();
  });
}
