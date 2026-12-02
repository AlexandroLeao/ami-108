import assert from 'node:assert/strict';

const dashboardUid = 'ami-observability';
const prometheusUid = 'ami-prometheus';
const tempoUid = 'ami-tempo';

export async function checkVisualization({ address, password, results, privateValues, waitFor }) {
  const origin = new URL(address);
  assert.equal(origin.protocol, 'http:');
  assert.equal(origin.hostname, '127.0.0.1');
  assert.ok(password);
  const authorization = 'Basic ' + Buffer.from('ami-lab:' + password).toString('base64');

  async function get(path, params) {
    const url = new URL(path, origin);
    for (const [key, value] of Object.entries(params ?? {})) url.searchParams.set(key, value);
    const response = await fetch(url, {
      headers: { Authorization: authorization, Accept: 'application/json' },
      signal: AbortSignal.timeout(3500), redirect: 'error',
    });
    if (response.status === 404) return null;
    assert.equal(response.status, 200, path);
    const raw = await response.text();
    for (const value of [password, ...privateValues]) {
      assert.ok(value && !raw.includes(value), 'Private marker in Grafana response');
    }
    return JSON.parse(raw);
  }

  for (const path of ['/api/dashboards/uid/' + dashboardUid,
    '/api/datasources/proxy/uid/' + prometheusUid + '/api/v1/query?query=up',
    '/api/datasources/proxy/uid/' + tempoUid + '/api/search']) {
    const response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(2500) });
    assert.equal(response.status, 401, 'Anonymous Grafana access: ' + path);
  }

  for (const [uid, type] of [[prometheusUid, 'prometheus'], [tempoUid, 'tempo']]) {
    const datasource = await get('/api/datasources/uid/' + uid);
    assert.equal(datasource.uid, uid);
    assert.equal(datasource.type, type);
    assert.equal(datasource.readOnly, true);
  }
  const provisioned = await get('/api/dashboards/uid/' + dashboardUid);
  assert.equal(provisioned.meta.provisioned, true);
  const panels = provisioned.dashboard.panels.filter(panel => panel.type !== 'row');
  assert.equal(panels.length, 14);

  const queryPath = '/api/datasources/proxy/uid/' + prometheusUid + '/api/v1/query';
  async function promql(expression) {
    const response = await get(queryPath, { query: expression.replaceAll('$__rate_interval', '1m') });
    assert.equal(response.status, 'success');
    return response.data.result;
  }
  const up = await waitFor(async () => {
    const samples = await promql('up{job=~"ami-api|ami-ai"}');
    return samples.filter(sample => sample.value[1] === '1').length === 2 && samples;
  });
  const outcomes = await promql('sum by(outcome) (ami_ai_generation_results_total)');
  assert.deepEqual(outcomes.map(row => [row.metric.outcome, row.value[1]]).sort(), [
    ['timeout', '1'], ['validated', '1'],
  ]);
  const queryResults = [];
  for (const panel of panels) {
    for (const target of panel.targets) {
      assert.equal(target.datasource.uid, prometheusUid);
      const result = await promql(target.expr);
      queryResults.push({
        panel: panel.title, query: target.expr.replaceAll('$__rate_interval', '1m'),
        series: result.map(row => ({ labels: row.metric, value: row.value[1] })),
      });
    }
  }

  const proxy = '/api/datasources/proxy/uid/' + tempoUid;
  for (const [index, result] of results.entries()) {
    const traceql = '{ span.ami.correlation_id = "' + result.id + '" }';
    const selected = await waitFor(async () => {
      const search = await get(proxy + '/api/search', { q: traceql });
      for (const item of search?.traces ?? []) {
        const traceId = item.traceID;
        assert.match(traceId, /^[a-f0-9]{32}$/i);
        const trace = await get(proxy + '/api/traces/' + traceId);
        const groups = trace?.batches ?? trace?.resourceSpans ?? [];
        const spans = groups.flatMap(group => {
          const service = group.resource.attributes.find(attr => attr.key === 'service.name').value.stringValue;
          return group.scopeSpans.flatMap(scope => scope.spans.map(span => ({
            ...span, service, attrs: Object.fromEntries((span.attributes ?? []).map(attr => [attr.key, attr.value])),
          })));
        });
        if (spans.length === 3) return { traceId, spans };
      }
      return false;
    });
    const root = selected.spans.find(span => span.name === 'game.request' && span.service === 'ami-api');
    const outbound = selected.spans.find(span => span.name === 'ai.generate' && span.service === 'ami-api');
    const server = selected.spans.find(span => span.name === 'ai.generate' && span.service === 'ami-ai');
    assert.ok(root && outbound && server);
    assert.ok(!root.parentSpanId);
    assert.equal(outbound.parentSpanId, root.spanId);
    assert.equal(server.parentSpanId, outbound.spanId);
    assert.equal(root.attrs['ami.correlation_id'].stringValue, result.id);
    assert.equal(server.attrs['ami.correlation_id'].stringValue, result.id);
    for (const span of [outbound, server]) {
      assert.equal(span.attrs['ami.generation.outcome'].stringValue, index ? 'fallback' : 'validated');
    }
    const attrs = new Set(['ami.correlation_id', 'http.response.status_code', 'ami.generation.outcome']);
    for (const span of selected.spans) {
      assert.ok(Object.keys(span.attrs).every(key => attrs.has(key)));
      assert.ok(!span.events?.length && !span.links?.length && !span.traceState && !span.status?.message);
    }
    console.log(JSON.stringify({
      traceId: selected.traceId, correlationId: result.id, traceql,
      spans: [root, outbound, server].map(span => ({
        service: span.service, name: span.name, spanId: span.spanId, parentSpanId: span.parentSpanId ?? null,
        durationMs: Number(BigInt(span.endTimeUnixNano) - BigInt(span.startTimeUnixNano)) / 1e6,
        outcome: span.attrs['ami.generation.outcome']?.stringValue,
      })),
    }));
  }
  console.log(JSON.stringify({ dashboard: dashboardUid, up, queryResults }));
  console.log('Grafana integration passed (provisioning, dashboard queries, Tempo searches and trace hierarchy).');
}
