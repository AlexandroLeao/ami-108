import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function source(path) {
  return readFileSync(new URL('../' + path, import.meta.url), 'utf8');
}
const dashboard = JSON.parse(source('infra/grafana/dashboards/ami-operations.json'));
assert.equal(dashboard.uid, 'ami-observability');
assert.equal(dashboard.editable, false);
const ids = dashboard.panels.map(panel => panel.id);
assert.equal(new Set(ids).size, ids.length);
const panels = dashboard.panels.filter(panel => panel.type !== 'row');
assert.equal(panels.length, 14);
assert.equal(panels.flatMap(panel => panel.targets).length, 15);
for (const panel of panels) {
  assert.equal(panel.datasource.uid, 'ami-prometheus');
  for (const target of panel.targets) {
    assert.equal(target.datasource.uid, 'ami-prometheus');
    assert.ok(target.expr);
    if (target.expr.includes('histogram_quantile')) assert.match(target.expr, /by\([^)]*\ble\b/);
  }
}
assert.match(source('infra/grafana/provisioning/datasources/ami.yml'),
  /uid: ami-prometheus[\s\S]*url: http:\/\/127\.0\.0\.1:19090[\s\S]*uid: ami-tempo[\s\S]*url: http:\/\/127\.0\.0\.1:3200/);
const grafana = source('infra/grafana/grafana.ini');
assert.match(grafana, /^http_addr = 127\.0\.0\.1$/m);
assert.match(grafana, /^\[auth\.anonymous\]\s*enabled = false$/m);
assert.match(grafana, /^\[public_dashboards\]\s*enabled = false$/m);
assert.doesNotMatch(grafana, /^admin_password\s*=/m);
const tempo = source('infra/tempo/tempo.yml');
assert.match(tempo, /^ +http_listen_address: 127\.0\.0\.1$/m);
assert.match(tempo, /^ +grpc_listen_address: 127\.0\.0\.1$/m);
assert.match(tempo, /^ +endpoint: 127\.0\.0\.1:14318$/m);
assert.match(tempo, /^ +backend: local$/m);
assert.match(tempo, /^ +block_retention: 1h$/m);
console.log('Grafana and Tempo configuration guards passed.');
