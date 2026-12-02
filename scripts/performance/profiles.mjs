export const WEB_ORIGIN = 'http://127.0.0.1:3000';
export const API_ORIGIN = 'http://127.0.0.1:3001';
export const AI_ORIGIN = 'http://127.0.0.1:18000';
export const LAB_DB_PORT = 15432;
export const LAB_DB_USER = 'ami_perf';
export const K6_VERSION = '2.4.0';
export const MAX_ADVANCES = 90;

const paths = Object.freeze({
  session: '/api/game/session',
  view: '/api/game/view',
  command: '/api/game/commands',
  consult: '/api/game/commands',
  replay: '/api/game/commands',
});

export function target(origin, operation) {
  if (origin !== WEB_ORIGIN || !Object.hasOwn(paths, operation)) throw new Error('Unsafe performance target');
  return WEB_ORIGIN + paths[operation];
}

export const profiles = Object.freeze({
  smoke:  Object.freeze({ vus: 1, iterations: 1, flow: 'smoke', duration: 15, p95: 750 }),
  basic:  Object.freeze({ vus: 1, iterations: 6, flow: 'reads', duration: 15, p95: 750 }),
  flow1:  Object.freeze({ vus: 1, iterations: 4, flow: 'game', duration: 20, p95: 750 }),
  flow2:  Object.freeze({ vus: 2, iterations: 4, flow: 'game', duration: 20, p95: 750 }),
  flow5:  Object.freeze({ vus: 5, iterations: 4, flow: 'game', duration: 25, p95: 750 }),
  replay: Object.freeze({ vus: 2, iterations: 1, flow: 'replay', duration: 25, p95: 750, providerDelay: 0.04 }),
  ai:     Object.freeze({ vus: 1, iterations: 1, flow: 'ai', duration: 25, p95: 750, providerDelay: 0.04 }),
  timeout:Object.freeze({ vus: 1, iterations: 1, flow: 'ai', duration: 25, p95: 4000, providerDelay: 4 }),
  observed: Object.freeze({ vus: 2, iterations: 4, flow: 'game', duration: 20, p95: 750, telemetry: 'observed' }),
  offline:  Object.freeze({ vus: 1, iterations: 1, flow: 'smoke', duration: 15, p95: 750, telemetry: 'offline' }),
});
export const plan = Object.freeze(Object.keys(profiles));

export function profileFor(name) {
  if (!Object.hasOwn(profiles, name)) throw new Error('Unknown performance profile');
  return profiles[name];
}

export function limits(profile) {
  const sessions = profile.vus * profile.iterations;
  const each = { smoke: 4, reads: 4, game: 7, replay: MAX_ADVANCES + 5, ai: MAX_ADVANCES + 4 };
  return {
    sessions,
    requests: each[profile.flow] * sessions,
    attempts: profile.providerDelay === undefined ? 0 : 2 * sessions,
  };
}

export function disposableDatabase(name, password) {
  if (!plan.some(profile => name === 'ami_perf_' + profile) ||
      !/^[a-f0-9]{40}$/.test(password)) throw new Error('Unsafe performance database');
  return 'postgresql://' + LAB_DB_USER + ':' + password + '@127.0.0.1:' + LAB_DB_PORT + '/' + name +
    '?schema=public&connection_limit=5';
}
