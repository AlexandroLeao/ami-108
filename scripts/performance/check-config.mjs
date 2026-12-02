import assert from 'node:assert/strict';
import { disposableDatabase, limits, plan, profileFor, target, WEB_ORIGIN } from './profiles.mjs';

assert.equal(target(WEB_ORIGIN, 'view'), 'http://127.0.0.1:3000/api/game/view');
for (const value of [
  'https://ami-108.vercel.app', 'https://example.vercel.app', 'https://api.groq.com',
  'http://localhost:3000', 'http://127.1:3000', 'http://[::1]:3000', 'http://127.0.0.1:80',
  'http://user:pass@127.0.0.1:3000', WEB_ORIGIN + '/', WEB_ORIGIN + '?next=https://example.com',
  'http://127.0.0.1:3000@example.com',
]) assert.throws(() => target(value, 'view'), /Unsafe/);
for (const value of ['/health', 'constructor', '__proto__', 'metrics', 'https://example.com']) {
  assert.throws(() => target(WEB_ORIGIN, value), /Unsafe/);
}
assert.throws(() => profileFor('100-vus'), /Unknown/);
assert.throws(() => disposableDatabase('ami_prod', '1'.repeat(40)), /Unsafe/);
assert.throws(() => disposableDatabase('ami_perf_smoke', 'production-secret'), /Unsafe/);
assert.equal(new URL(disposableDatabase('ami_perf_smoke', '1'.repeat(40))).origin, 'null');
assert.equal(new URL(disposableDatabase('ami_perf_smoke', '1'.repeat(40))).host, '127.0.0.1:15432');
const totals = { requests: 0, sessions: 0, attempts: 0, duration: 0 };
for (const name of plan) {
  const profile = profileFor(name);
  const bounds = limits(profile);
  assert.ok(profile.vus > 0 && profile.vus <= 5);
  assert.ok(profile.iterations > 0 && profile.iterations <= 6);
  assert.ok(profile.duration > 0 && profile.duration <= 25);
  assert.ok(bounds.sessions <= 20 && bounds.requests <= 190 && bounds.attempts <= 4);
  for (const key of ['requests', 'sessions', 'attempts']) totals[key] += bounds[key];
  totals.duration += profile.duration;
}
assert.ok(totals.requests <= 700 && totals.sessions <= 56 && totals.attempts <= 8 && totals.duration <= 210);
console.log('Offline performance target and workload guards passed.');
