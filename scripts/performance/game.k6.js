import { check, fail, sleep } from 'k6';
import http from 'k6/http';
import { Counter } from 'k6/metrics';
import { MAX_ADVANCES, profileFor, target, WEB_ORIGIN } from './profiles.mjs';

const name = __ENV.AMI_PERF_PROFILE;
const profile = profileFor(name);
const completed = new Counter('performance_flows_completed');
const thresholds = {
  checks: [{ threshold: 'rate==1', abortOnFail: true }],
  http_req_failed: [{ threshold: 'rate==0', abortOnFail: true }],
  http_req_duration: [`p(95)<${profile.p95}`],
  performance_flows_completed: [`count==${profile.vus * profile.iterations}`],
  iterations: [`count==${profile.vus * profile.iterations}`],
};
if (profile.providerDelay !== undefined) {
  thresholds['http_req_duration{operation:consult}'] = [name === 'timeout' ? 'max<6000' : 'max<1200'];
}

export const options = {
  scenarios: {
    [name]: { executor: 'per-vu-iterations', vus: profile.vus, iterations: profile.iterations,
      maxDuration: profile.duration + 's', gracefulStop: '0s' },
  },
  thresholds,
  maxRedirects: 0,
  systemTags: ['scenario', 'name', 'status', 'method', 'expected_response'],
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'max', 'count'],
};

function assert(value, label) {
  if (!check(value, { [label]: Boolean })) fail(label);
}

function args(operation, jar, body) {
  return {
    method: body ? 'POST' : 'GET',
    url: target(WEB_ORIGIN, operation),
    body: body && JSON.stringify(body),
    params: {
      jar, redirects: 0, timeout: '6s', tags: { name: operation, operation },
      headers: { Origin: WEB_ORIGIN, ...(body && { 'Content-Type': 'application/json' }) },
    },
  };
}

function responseBody(response, status) {
  assert(response.status === status, 'expected HTTP status');
  return response.json();
}

function call(operation, jar, body, status = 200) {
  const request = args(operation, jar, body);
  return responseBody(http.request(request.method, request.url, request.body, request.params), status);
}

function command(view, action) {
  assert(action && typeof action.id === 'string', 'authorized action available');
  return { commandId: crypto.randomUUID(), expectedRevision: view.revision, actionId: action.id };
}

function verifyTransition(before, after, locale) {
  assert(after.view.revision === before.revision + 1, 'command advanced one revision');
  assert(after.view.locale === locale && after.view.pending === false, 'session isolation and settled view');
}

export default function () {
  const locale = name === 'timeout' || (profile.flow === 'game' && __VU % 2 === 0) ? 'en' : 'pt-BR';
  const jar = new http.CookieJar();
  let current = call('session', jar, { locale }, 201);
  assert(current.revision === 0 && current.locale === locale, 'new isolated session');
  const read = () => {
    const view = call('view', jar);
    assert(view.revision === current.revision && view.locale === locale, 'persisted revision and locale');
  };
  read();
  if (profile.flow === 'reads') {
    read();
    read();
  } else if (profile.flow === 'game' || profile.flow === 'smoke') {
    const steps = profile.flow === 'smoke' ? 1 : 4;
    for (let index = 0; index < steps; index++) {
      const result = call('command', jar, command(current, current.actions[0]));
      assert(result.status === 'APPLIED', 'new command accepted');
      verifyTransition(current, result, locale);
      current = result.view;
    }
    read();
  } else {
    let consult = current.actions.find(action => action.kind === 'CONSULT');
    for (let index = 0; index < MAX_ADVANCES && !consult; index++) {
      const result = call('command', jar, command(current, current.actions[0]));
      assert(result.status === 'APPLIED', 'setup command accepted');
      verifyTransition(current, result, locale);
      current = result.view;
      consult = current.actions.find(action => action.kind === 'CONSULT');
    }
    assert(consult && current.diagnostics?.energy === 3, 'consultation available with full energy');
    const body = command(current, consult);
    const outcomes = profile.flow === 'replay'
      ? http.batch([args('consult', jar, body), args('replay', jar, body)]).map(response => responseBody(response, 200))
      : [call('consult', jar, body)];
    assert(outcomes.map(result => result.status).sort().join(',') ===
      (profile.flow === 'replay' ? 'APPLIED,REPLAYED' : 'APPLIED'), 'command applied once');
    for (const result of outcomes) {
      verifyTransition(current, result, locale);
      assert(result.commandId === body.commandId && result.view.diagnostics?.energy === 2, 'consultation debited once');
    }
    current = outcomes[0].view;
    read();
  }
  if (profile.flow === 'game' || profile.flow === 'reads') sleep(0.15);
  completed.add(1);
}

export function handleSummary(data) {
  return { 'summary.json': JSON.stringify({ profile: name, metrics: data.metrics }) };
}
