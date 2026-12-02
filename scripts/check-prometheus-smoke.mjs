import assert from 'node:assert/strict';

const allowedLabels = {
  operation: new Set(['session', 'view', 'commands', 'locale', 'asset', 'health', 'ready', 'generate', 'other']),
  status_class: new Set(['1xx', '2xx', '3xx', '4xx', '5xx', 'other']),
  outcome: new Set(['validated', 'communication', 'timeout', 'unavailable', 'invalid_output', 'budget_exceeded', 'unauthorized_context', 'other']),
};
const allowedBuckets = new Set(['0.005', '0.01', '0.025', '0.05', '0.1', '0.25', '0.5', '1', '1.0', '2.5', '5', '5.0', '10', '10.0', '+Inf']);

export async function checkMetrics({ web, api, ai, token, privateValues, prometheus, waitFor }) {
  assert.equal((await fetch(api + '/health/ready')).status, 200);
  const unauthenticated = await Promise.all([api, ai].map(url => fetch(url + '/internal/metrics')));
  assert.deepEqual(unauthenticated.map(response => response.status), [404, 404]);
  assert.equal((await fetch(web + '/api/game/metrics', { headers: { Authorization: 'Bearer ' + token } })).status, 404);
  const [apiMetrics, aiMetrics] = await Promise.all([api, ai].map(async url => {
    const response = await fetch(url + '/internal/metrics', {
      headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(1000),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/plain|application\/openmetrics-text/);
    const raw = await response.text();
    for (const privateValue of [token, ...privateValues]) {
      assert.ok(privateValue && !raw.includes(privateValue), 'Private value in scrape response');
    }
    const lines = raw.split('\n').filter(line => line && !line.startsWith('#'));
    for (const line of lines) {
      assert.match(line, /^ami_(api|ai)_[a-z_]+\{/);
      const labels = line.slice(line.indexOf('{') + 1, line.indexOf('}')).split(',');
      for (const label of labels) {
        const [, name, value] = /^([a-z_]+)="([^"]+)"$/.exec(label) ?? [];
        assert.ok(name === 'le' ? allowedBuckets.has(value) : allowedLabels[name]?.has(value));
      }
    }
    assert.ok(lines.length < 200, 'Smoke traffic must not create excess series');
    return raw;
  }));
  const value = (raw, series) => Number(raw.split('\n').find(line => line.startsWith(series + ' '))?.split(' ')[1]);
  for (const outcome of ['validated', 'timeout']) {
    assert.equal(value(apiMetrics, `ami_api_ai_client_attempts_total{outcome="${outcome}"}`), 1);
    assert.equal(value(aiMetrics, `ami_ai_provider_attempts_total{outcome="${outcome}"}`), 1);
    assert.equal(value(aiMetrics, `ami_ai_provider_duration_seconds_count{outcome="${outcome}"}`), 1);
  }
  assert.match(apiMetrics, /ami_api_http_request_duration_seconds_count\{[^\n]*operation="commands"/);
  if (!prometheus) return;
  const address = new URL(prometheus);
  assert.equal(address.hostname, '127.0.0.1');
  const query = async expression => {
    const url = new URL('/api/v1/query', address);
    url.searchParams.set('query', expression);
    const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
    assert.equal(response.status, 200);
    const answer = await response.json();
    assert.equal(answer.status, 'success');
    return answer.data.result.map(series => ({ labels: series.metric, value: Number(series.value[1]) }));
  };
  await waitFor(async () => {
    const totals = await Promise.all([
      query('sum(ami_ai_provider_attempts_total)'),
      query('sum(ami_api_ai_client_attempts_total)'),
    ]);
    return totals.every(result => result[0]?.value === 2);
  });
  const count = '(ami_api_http_request_duration_seconds_count or ami_ai_http_request_duration_seconds_count)';
  const bucket = '(ami_api_http_request_duration_seconds_bucket or ami_ai_http_request_duration_seconds_bucket)';
  const volume = 'sum by(job) ' + count;
  const errors = 'sum by(job) (ami_api_http_request_duration_seconds_count{status_class=~"4xx|5xx"} or ami_ai_http_request_duration_seconds_count{status_class=~"4xx|5xx"})';
  const expressions = [
    volume,
    '(' + errors + ' or (0 * ' + volume + ')) / ' + volume,
    'histogram_quantile(0.50, sum by(job,le) (' + bucket + '))',
    'histogram_quantile(0.95, sum by(job,le) (' + bucket + '))',
    'sum(ami_ai_generation_results_total{outcome!="validated"})',
    'sum(ami_ai_provider_attempts_total{outcome="timeout"})',
    'up{job=~"ami-api|ami-ai"}',
    'scrape_samples_scraped{job=~"ami-api|ami-ai"}',
  ];
  for (const [index, expression] of expressions.entries()) {
    const result = await query(expression);
    assert.ok(result.length && result.every(row => Number.isFinite(row.value)));
    if (index === 4 || index === 5) assert.ok(result.every(row => row.value === 1));
    if (index === 6) assert.equal(result.filter(row => row.value === 1).length, 2);
    if (index === 7) assert.equal(result.filter(row => row.value > 0).length, 2);
    console.log(JSON.stringify({ expression, result }));
  }
  console.log('Prometheus collection and PromQL checks passed.');
}
