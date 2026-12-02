// Run against a freshly migrated, disposable loopback database named ami_test.
import assert from 'node:assert/strict';
import { checkVisualization } from './check-grafana-smoke.mjs';
import { checkMetrics } from './check-prometheus-smoke.mjs';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const db = new URL(process.env.AMI_TEST_DATABASE_URL);
assert.equal(db.protocol, 'postgresql:');
assert.equal(db.hostname, '127.0.0.1');
assert.equal(db.pathname, '/ami_test');
const web = 'http://127.0.0.1:3000';
const api = 'http://127.0.0.1:3001';
const ai = 'http://127.0.0.1:18000';
const apiToken = 'synthetic-api-correlation-token';
const aiToken = 'synthetic-ai-correlation-token';
const traceFile = process.env.AMI_TRACE_CAPTURE;
const tracePort = process.env.AMI_OTLP_PORT;
const metricsToken = process.env.AMI_METRICS_TOKEN;
const prometheus = process.env.AMI_PROMETHEUS_URL;
assert.ok(!prometheus || metricsToken, 'Prometheus check requires a synthetic metrics token');
assert.ok(!traceFile || tracePort, 'Capture requires a loopback OTLP port');
const spoofedTrace = '11111111111111111111111111111111';
const marker = 'synthetic-private-log-marker';
const spoof = randomUUID();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const env = { PATH: process.env.PATH, NEXT_TELEMETRY_DISABLED: '1' };
const children = [];
const output = new Map();

function start(service, binary, args, cwd, extra = {}) {
  const child = spawn(binary, args, { cwd, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  output.set(service, '');
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', chunk => output.set(service, output.get(service) + chunk.toString()));
  }
  child.on('error', error => output.set(service, output.get(service) + error.name));
}

const python = `
import asyncio
import os
import uvicorn
from app.main import create_app

class Stub:
    async def generate(self, context):
        if context.locale == "en":
            await asyncio.sleep(4)
        return context.approved_text

uvicorn.run(create_app(Stub(), os.environ["AMI_AI_INTERNAL_TOKEN"]),
            host="127.0.0.1", port=18000, access_log=False, proxy_headers=False)
`;

async function waitFor(check) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await check();
    if (result) return result;
    await delay(100);
  }
  throw new Error('Service or sanitized log did not become ready');
}

function entries(service, id) {
  return output.get(service).split('\n').flatMap(line => {
    try {
      const row = JSON.parse(line);
      return row.correlationId === id ? [row] : [];
    } catch {
      return [];
    }
  });
}

async function call(endpoint, body, cookie) {
  const response = await fetch(web + '/api/game/' + endpoint, {
    method: body ? 'POST' : 'GET',
    headers: {
      Origin: web, 'X-Correlation-ID': spoof,
      traceparent: '00-' + spoofedTrace + '-1111111111111111-01',
      tracestate: 'synthetic=' + marker, baggage: 'probe=' + marker,
      ...(cookie && { Cookie: cookie }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  const id = response.headers.get('x-correlation-id');
  assert.match(id, uuid);
  assert.notEqual(id, spoof);
  return { response, id };
}

async function consult(locale) {
  const session = await call('session', { locale });
  assert.equal(session.response.status, 201);
  const cookie = session.response.headers.get('set-cookie').split(';')[0];
  let view = await session.response.json();
  for (let step = 0; step < 80; step++) {
    const command = { commandId: randomUUID(), expectedRevision: view.revision, actionId: view.actions[0].id };
    const { response, id } = await call('commands', command, cookie);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.status, 'APPLIED');
    view = result.view;
    const apiRows = await waitFor(() => entries('api', id).some(row => row.event === 'http.completed') && entries('api', id));
    const outbound = apiRows.find(row => row.event === 'ai.completed');
    if (!outbound) continue;
    const [model] = await waitFor(() => entries('ai', id).length && entries('ai', id));
    const [facade] = await waitFor(() => entries('web', id).length && entries('web', id));
    assert.equal(model.statusCode, 200);
    assert.equal(facade.statusCode, 200);
    assert.equal(outbound.errorCode, locale === 'en' ? 'TIMEOUT' : undefined);
    assert.equal(model.errorCode, locale === 'en' ? 'TIMEOUT' : undefined);
    const replay = await call('commands', command, cookie);
    assert.equal(replay.response.status, 200);
    const repeated = await replay.response.json();
    assert.equal(repeated.status, 'REPLAYED');
    assert.deepEqual(repeated.view, view);
    assert.notEqual(replay.id, id);
    assert.equal(entries('ai', replay.id).length, 0);
    return { id, sample: [facade, ...apiRows, model], privateValues: [cookie, cookie.split('=')[1], command.commandId, view.text] };
  }
  throw new Error('No eligible generation reached');
}

try {
  const labEnv = {
    ...(tracePort ? { AMI_OTLP_PORT: tracePort } : {}),
    ...(metricsToken ? { AMI_METRICS_TOKEN: metricsToken } : {}),
  };
  start('ai', '.venv/bin/python', ['-u', '-c', python], 'services/ai', { ...labEnv, AMI_AI_INTERNAL_TOKEN: aiToken });
  start('api', process.execPath, ['dist/main.js'], 'apps/api', {
    ...labEnv, DATABASE_URL: db.href, AMI_DEV_PREVIEW: '1', AMI_AI_GENERATION: '1',
    AI_SERVICE_URL: ai, AMI_AI_INTERNAL_TOKEN: aiToken, AMI_API_INTERNAL_TOKEN: apiToken,
  });
  start('web', process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '3000'], 'apps/web', {
    API_URL: api, AMI_DEV_PREVIEW: '1', AMI_API_INTERNAL_TOKEN: apiToken,
  });
  for (const origin of [web, api, ai]) {
    await waitFor(async () => {
      try { return (await fetch(origin + '/health', { signal: AbortSignal.timeout(500) })).ok; }
      catch { return false; }
    });
  }

  const denied = await fetch(api + '/game/view?private=' + marker, {
    headers: { 'X-Correlation-ID': spoof, Cookie: 'probe=' + marker },
  });
  assert.equal(denied.status, 401);
  assert.match(denied.headers.get('x-correlation-id'), uuid);
  assert.notEqual(denied.headers.get('x-correlation-id'), spoof);
  const malformed = await fetch(api + '/game/view', {
    headers: { 'X-Correlation-ID': marker, 'X-Ami-Internal-Token': apiToken },
  });
  assert.match(malformed.headers.get('x-correlation-id'), uuid);
  const missing = await fetch(api + '/game/view');
  assert.match(missing.headers.get('x-correlation-id'), uuid);
  const rejected = await call('view?private=' + marker);
  assert.equal(rejected.response.status, 400);

  const results = await Promise.all([consult('pt-BR'), consult('en')]);
  assert.notEqual(results[0].id, results[1].id);
  const allLogs = [...output.values()].join('\n');
  for (const privateValue of [marker, apiToken, aiToken, spoof, ...results.flatMap(result => result.privateValues)]) {
    assert.ok(privateValue);
    assert.ok(!allLogs.includes(privateValue), 'Private value appeared in service output');
  }
  const allowed = ['timestamp', 'service', 'severity', 'event', 'correlationId', 'statusCode', 'durationMs', 'errorCode'];
  for (const row of results.flatMap(result => result.sample)) {
    assert.ok(Object.keys(row).every(key => allowed.includes(key)));
    assert.match(row.timestamp, /^\d{4}-\d{2}-\d{2}T/);
    assert.ok(Number.isInteger(row.durationMs) && row.durationMs >= 0);
    console.log(JSON.stringify(row));
  }
  const privateValues = [marker, apiToken, aiToken, spoof, ...results.flatMap(result => result.privateValues)];
  if (metricsToken) {
    await checkMetrics({ web, api, ai, token: metricsToken, privateValues, prometheus, waitFor });
  } else {
    const responses = await Promise.all([api, ai].map(url => fetch(url + '/internal/metrics')));
    assert.deepEqual(responses.map(response => response.status), [404, 404]);
  }
  if (traceFile) {
    const capture = await waitFor(async () => {
      const raw = await readFile(traceFile, 'utf8');
      const spans = raw.trim().split('\n').filter(Boolean).flatMap(line =>
        JSON.parse(line).resourceSpans.flatMap(resource => resource.scopeSpans.flatMap(scope =>
          scope.spans.map(span => ({
            ...span,
            service: resource.resource.attributes.find(a => a.key === 'service.name').value.stringValue,
            attrs: Object.fromEntries((span.attributes ?? []).map(a => [a.key, a.value])),
          })),
        )),
      );
      const groups = results.map(result => spans.filter(span =>
        span.attrs['ami.correlation_id']?.stringValue === result.id,
      ));
      if (groups.some(group => group.length < 2)) return false;
      const chains = groups.map(group => spans.filter(span => span.traceId === group[0].traceId));
      return chains.every(chain => chain.length >= 3) && { raw, spans, chains };
    });
    for (const privateValue of [marker, apiToken, aiToken, spoof, ...results.flatMap(result => result.privateValues)]) {
      assert.ok(!capture.raw.includes(privateValue), 'Private value appeared in trace payload');
    }
    assert.notEqual(capture.chains[0][0].traceId, capture.chains[1][0].traceId);
    const allowedAttrs = new Set(['ami.correlation_id', 'ami.generation.outcome', 'http.response.status_code']);
    for (const span of capture.spans) {
      assert.ok(Object.keys(span.attrs).every(key => allowedAttrs.has(key)));
      assert.ok(!span.events?.length && !span.links?.length && !span.traceState && !span.status?.message);
      assert.notEqual(Buffer.from(span.traceId, 'base64').toString('hex'), spoofedTrace);
    }
    for (const [index, chain] of capture.chains.entries()) {
      assert.equal(chain.length, 3);
      const root = chain.find(span => span.name === 'game.request');
      const client = chain.find(span => span.name === 'ai.generate' && span.service === 'ami-api');
      const child = chain.find(span => span.name === 'ai.generate' && span.service === 'ami-ai');
      assert.ok(root && client && child);
      assert.equal(root.service, 'ami-api');
      assert.equal(root.kind, 'SPAN_KIND_SERVER');
      assert.equal(client.kind, 'SPAN_KIND_CLIENT');
      assert.equal(child.kind, 'SPAN_KIND_SERVER');
      assert.ok(!root.parentSpanId);
      assert.equal(client.parentSpanId, root.spanId);
      assert.equal(child.parentSpanId, client.spanId);
      assert.equal(child.attrs['ami.correlation_id'].stringValue, results[index].id);
      assert.equal(root.attrs['ami.correlation_id'].stringValue, results[index].id);
      for (const span of [client, child]) {
        assert.equal(span.attrs['ami.generation.outcome'].stringValue, index ? 'fallback' : 'validated');
      }
      const hex = value => Buffer.from(value, 'base64').toString('hex');
      console.log(JSON.stringify({
        traceId: hex(root.traceId), correlationId: results[index].id,
        spans: [root, client, child].map(span => ({
          service: span.service, name: span.name, kind: span.kind, id: hex(span.spanId),
          parent: span.parentSpanId ? hex(span.parentSpanId) : null,
          outcome: span.attrs['ami.generation.outcome']?.stringValue,
        })),
      }));
    }
    console.log('OTLP trace smoke passed (parentage, isolation, explicit attributes and privacy).');
  }
  if (process.env.AMI_GRAFANA_URL) {
    assert.ok(metricsToken && prometheus && tracePort && !traceFile, 'Grafana lab uses Tempo as the only OTLP receiver');
    await checkVisualization({
      address: process.env.AMI_GRAFANA_URL, password: process.env.AMI_GRAFANA_PASSWORD,
      results, privateValues: [metricsToken, ...privateValues], waitFor,
    });
  }
  console.log('Three-service correlation smoke passed (validated and timed-out stub, replay and privacy).');
} finally {
  for (const child of children) child.kill('SIGTERM');
}
