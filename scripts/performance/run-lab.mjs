import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, openSync, readFileSync, statfsSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:net';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { AI_ORIGIN, API_ORIGIN, disposableDatabase, K6_VERSION, LAB_DB_PORT, LAB_DB_USER,
  limits, plan, profileFor, WEB_ORIGIN } from './profiles.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
assert.ok(args.length <= 1, 'Use a profile name or run the full plan');
const selected = args.length ? profileFor(args[0]) : null;
const cases = selected ? [args[0]] : plan;
const baseEnv = { PATH: process.env.PATH, NEXT_TELEMETRY_DISABLED: '1', GOMAXPROCS: '1' };
const k6 = process.env.AMI_PERF_K6;
assert.ok(k6 && isAbsolute(k6), 'Set AMI_PERF_K6 to the absolute path of the verified binary');
const scratch = process.env.AMI_PERF_OUTPUT ?? '/tmp';
assert.ok(isAbsolute(scratch));
const binaryPath = process.execPath;
const fixture = join(root, 'scripts/performance/mock-ai.py');
const summaryPath = join(root, 'scripts/performance/game.k6.js');
const sql = readFileSync(join(root, 'scripts/performance/integrity.sql'), 'utf8');
const token = randomBytes(20).toString('hex');
const aiToken = randomBytes(20).toString('hex');
const password = randomBytes(20).toString('hex');
const containerName = 'ami05-db-' + randomBytes(6).toString('hex');
const active = new Set();
let container;

function command(bin, args, { env = baseEnv, cwd = root, input } = {}) {
  const result = spawnSync(bin, args, { cwd, env, input, encoding: 'utf8', timeout: 25000 });
  assert.equal(result.status, 0, 'Local command failed: ' + bin);
  return result.stdout.trim();
}

function start(bin, args, directory, env, path, mode = 'w') {
  const fd = openSync(path, mode, 0o600);
  const child = spawn(bin, args, { cwd: directory, env: { ...baseEnv, ...env }, stdio: ['ignore', fd, fd] });
  closeSync(fd);
  active.add(child);
  child.once('exit', () => active.delete(child));
  child.once('error', () => active.delete(child));
  return child;
}

function childExit(child) {
  return new Promise(resolve => {
    if (child.exitCode !== null || child.signalCode !== null) resolve(child.exitCode);
    else {
      child.once('exit', resolve);
      child.once('error', () => resolve(null));
    }
  });
}

async function stop(children) {
  const done = children.map(childExit);
  for (const child of children) if (active.has(child)) child.kill('SIGTERM');
  await Promise.race([Promise.all(done), delay(1200)]);
  for (const child of children) if (active.has(child)) child.kill('SIGKILL');
  await Promise.all(done);
}

function freeMiB() {
  const fs = statfsSync(scratch);
  return Math.floor(fs.bavail * fs.bsize / (1024 * 1024));
}

async function waitHttp(url, children) {
  for (let i = 0; i < 80; i++) {
    assert.ok(children.every(child => active.has(child)), 'Lab service exited during startup');
    try {
      if ((await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(500) })).ok) return;
    } catch { /* Wait for the local child to listen. */ }
    await delay(250);
  }
  throw new Error('Local lab readiness timeout');
}

async function prometheusQuery(expression) {
  const url = new URL('http://127.0.0.1:19090/api/v1/query');
  url.searchParams.set('query', expression);
  const response = await fetch(url, { signal: AbortSignal.timeout(1000), redirect: 'error' });
  assert.equal(response.status, 200);
  return (await response.json()).data.result.map(row => [row.metric.job, Number(row.value[1])]);
}

async function waitForScrape(expression, accept) {
  for (let i = 0; i < 48; i++) {
    const values = await prometheusQuery(expression);
    if (accept(values)) return values;
    await delay(250);
  }
  throw new Error('Local Prometheus did not collect the expected samples in time');
}

function psql(database, statement) {
  return command('docker', ['exec', '-i', container, 'psql', '-XAt', '-v', 'ON_ERROR_STOP=1',
    '-U', LAB_DB_USER, '-d', database], { input: statement });
}

async function verifyPorts() {
  for (const port of [3000, 3001, 18000, LAB_DB_PORT, 14318, 14319, 19090]) {
    const server = createServer();
    await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
    await new Promise(resolve => server.close(resolve));
  }
}

function resources(children) {
  const rss = {};
  for (const [name, child] of Object.entries(children)) {
    try {
      const status = readFileSync('/proc/' + child.pid + '/status', 'utf8');
      rss[name] = Number(/^VmHWM:\s+(\d+)/m.exec(status)?.[1] ?? 0);
    } catch { /* Process may have just exited. */ }
  }
  return {
    rssKiB: rss,
    cgroupMiB: Math.round(Number(readFileSync('/sys/fs/cgroup/memory.current')) / 1048576),
    freeMiB: freeMiB(),
  };
}

async function caseRun(profileName, out) {
  const caseDir = join(out, profileName);
  await mkdir(caseDir, { mode: 0o700 });
  const profile = profileFor(profileName);
  const bounds = limits(profile);
  const dbName = 'ami_perf_' + profileName;
  const db = disposableDatabase(dbName, password);
  psql('postgres', 'CREATE DATABASE ' + dbName + '\n');
  assert.equal(psql(dbName, "SELECT current_database() || ':' || current_user || ':' || count(*) FROM pg_tables WHERE schemaname='public';"),
    dbName + ':' + LAB_DB_USER + ':0');
  try {
    command('pnpm', ['--filter', '@ami-108/api', 'exec', 'prisma', 'migrate', 'deploy'], {
      env: { ...baseEnv, DATABASE_URL: db },
    });
    const metricsEnv = profile.telemetry ? { AMI_METRICS_TOKEN: token } : {};
    const traceEnv = profile.telemetry ? { AMI_OTLP_PORT: profile.telemetry === 'observed' ? '14318' : '14319' } : {};
    const ai = start(join(root, 'services/ai/.venv/bin/python'), ['-u', fixture],
      join(root, 'services/ai'), { ...metricsEnv, ...traceEnv, PYTHONPATH: join(root, 'services/ai'),
        AMI_AI_INTERNAL_TOKEN: aiToken, AMI_PERF_DELAY: String(profile.providerDelay ?? 0),
        AMI_PERF_ATTEMPT_LIMIT: String(bounds.attempts) }, join(caseDir, 'ai.log'));
    const api = start(binaryPath, ['--require', join(root, 'scripts/performance/loopback-api.cjs'), 'dist/main.js'], join(root, 'apps/api'), {
      ...metricsEnv, ...traceEnv, DATABASE_URL: db,
      AMI_DEV_PREVIEW: '1', AMI_AI_GENERATION: profile.providerDelay === undefined ? '0' : '1',
      AI_SERVICE_URL: AI_ORIGIN, AMI_AI_INTERNAL_TOKEN: aiToken, AMI_API_INTERNAL_TOKEN: token,
    }, join(caseDir, 'api.log'));
    const web = start(binaryPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '3000'],
      join(root, 'apps/web'), { AMI_DEV_PREVIEW: '1', API_URL: API_ORIGIN, AMI_API_INTERNAL_TOKEN: token },
      join(caseDir, 'web.log'));
    await Promise.all([
      waitHttp(WEB_ORIGIN + '/health', [web]), waitHttp(API_ORIGIN + '/health/ready', [api, ai]),
    ]);
    if (profile.telemetry === 'observed') {
      const prometheus = process.env.AMI_PERF_PROMETHEUS_BIN;
      assert.ok(prometheus && isAbsolute(prometheus), 'Observed case requires a local Prometheus 3.16.0 binary');
      assert.match(command(prometheus, ['--version']), /version 3\.16\.0\b/);
      writeFileSync(join(caseDir, 'scrape-token'), token, { mode: 0o600 });
      writeFileSync(join(caseDir, 'prometheus.yml'), readFileSync(join(root, 'infra/prometheus/prometheus.yml')));
      const prom = start(prometheus, ['--config.file=prometheus.yml', '--storage.tsdb.path=tsdb',
        '--web.listen-address=127.0.0.1:19090'], caseDir, { GOMEMLIMIT: '140MiB' }, join(caseDir, 'prometheus.log'));
      const receiver = start(join(root, 'services/ai/.venv/bin/python'),
        [join(root, 'scripts/otlp-lab-receiver.py'), '14318'], caseDir, {}, join(caseDir, 'trace.jsonl'));
      await waitHttp('http://127.0.0.1:19090/-/ready', [prom, receiver]);
      await waitForScrape('up{job=~"ami-api|ami-ai"}',
        rows => rows.filter(row => row[1] === 1).length === 2);
    }

    const cpuUsage = () => Number(/^usage_usec\s+(\d+)/m.exec(readFileSync('/sys/fs/cgroup/cpu.stat', 'utf8'))?.[1]);
    const started = performance.now();
    const cpuStart = cpuUsage();
    const load = start(k6, ['run', '--no-usage-report', '--quiet', '--env', 'AMI_PERF_PROFILE=' + profileName, summaryPath],
      caseDir, { GOMEMLIMIT: '96MiB' }, join(caseDir, 'k6.log'));
    const observed = { cgroupPeakMiB: 0, freeMinMiB: Infinity, rssKiB: {} };
    let limitFailure;
    const monitor = setInterval(() => {
      const now = resources({ k6: load, web, api, ai });
      observed.cgroupPeakMiB = Math.max(observed.cgroupPeakMiB, now.cgroupMiB);
      observed.freeMinMiB = Math.min(observed.freeMinMiB, now.freeMiB);
      for (const [service, rss] of Object.entries(now.rssKiB)) {
        observed.rssKiB[service] = Math.max(observed.rssKiB[service] ?? 0, rss);
      }
      if (now.cgroupMiB > 6144 || now.freeMiB < 120) {
        limitFailure = 'Resource guard stopped load';
        load.kill('SIGKILL');
      }
    }, 100);
    const timeout = setTimeout(() => { limitFailure = 'Wall-clock load limit exceeded'; load.kill('SIGKILL'); },
      (profile.duration + 5) * 1000);
    const code = await childExit(load);
    clearInterval(monitor);
    observed.wallMs = Math.round(performance.now() - started);
    observed.cgroupCpuMs = Math.round((cpuUsage() - cpuStart) / 1000);
    clearTimeout(timeout);
    const integrity = JSON.parse(psql(dbName, sql));
    const aiLog = readFileSync(join(caseDir, 'ai.log'), 'utf8').split('\n');
    const attempts = aiLog.filter(line => line === 'PERF_STUB_ATTEMPT').length;
    const report = { profile: profileName, profileConfig: profile, bounds, code, limitFailure, integrity, attempts, resources: observed };
    if (profile.telemetry === 'observed') {
      const up = await prometheusQuery('up{job=~"ami-api|ami-ai"}');
      const counts = await waitForScrape(
        'sum by(job) (ami_api_http_request_duration_seconds_count or ami_ai_http_request_duration_seconds_count)',
        rows => rows.some(row => row[0] === 'ami-api' && row[1] >= bounds.requests),
      );
      const traceCapture = readFileSync(join(caseDir, 'trace.jsonl'), 'utf8');
      const traceBytes = Buffer.byteLength(traceCapture);
      const spans = traceCapture.trim().split('\n').filter(Boolean).flatMap(line =>
        JSON.parse(line).resourceSpans.flatMap(resource => resource.scopeSpans.flatMap(scope => scope.spans)));
      const logs = readFileSync(join(caseDir, 'api.log'), 'utf8');
      const correlatedSpans = spans.filter(span => span.attributes?.some(attr =>
        attr.key === 'ami.correlation_id' && logs.includes(attr.value.stringValue))).length;
      const p95 = await prometheusQuery('histogram_quantile(0.95,sum by(job,le)(ami_api_http_request_duration_seconds_bucket))');
      assert.equal(up.filter(row => row[1] === 1).length, 2);
      assert.ok(counts.some(row => row[0] === 'ami-api' && row[1] >= bounds.requests));
      assert.ok(traceBytes > 0 && correlatedSpans > 0);
      assert.ok(p95.some(row => row[0] === 'ami-api' && Number.isFinite(row[1])));
      report.telemetry = { up, counts, traceBytes, correlatedSpans, p95 };
    }
    writeFileSync(join(caseDir, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
    assert.equal(code, 0, 'k6 failed; see the private case logs and the aggregate verification record');
    const metrics = JSON.parse(readFileSync(join(caseDir, 'summary.json'), 'utf8')).metrics;
    assert.equal(metrics.iterations.values.count, bounds.sessions);
    assert.equal(metrics.performance_flows_completed?.values.count, bounds.sessions);
    assert.ok(metrics.http_reqs.values.count <= bounds.requests);
    if (!bounds.attempts) {
      assert.equal(metrics.http_reqs.values.count, bounds.requests);
      assert.equal(integrity.receipts, bounds.sessions * ({ reads: 0, smoke: 1, game: 4 })[profile.flow]);
    }
    assert.equal(integrity.sessions, bounds.sessions);
    assert.equal(integrity.invalidSessions + integrity.pending + integrity.publicBudgets + integrity.unexpectedOutcomes, 0);
    assert.equal(attempts, bounds.attempts);
    assert.ok(!aiLog.includes('PERF_STUB_LIMIT'), 'Mock provider budget exceeded');
    assert.equal(integrity.validated, profileName === 'timeout' ? 0 : bounds.attempts);
    assert.equal(integrity.timeouts, profileName === 'timeout' ? bounds.attempts : 0);
    assert.equal(integrity.consultationSlots, bounds.attempts ? bounds.sessions : 0);
    assert.equal(integrity.energyTwo, bounds.attempts ? bounds.sessions : 0);
    report.passed = true;
    writeFileSync(join(caseDir, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ profile: profileName, requests: metrics.http_reqs.values, latency: metrics.http_req_duration.values, ...report }));
  } finally {
    await stop([...active]);
  }
}

async function cleanup() {
  await stop([...active]);
  if (container) {
    const owned = container;
    container = undefined;
    command('docker', ['stop', '--time', '2', owned]);
  }
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  void cleanup().finally(() => process.exit(143));
});
try {
  assert.ok(freeMiB() >= 640, 'Reserve at least 640 MiB before creating the disposable Docker database');
  const [quota, period] = readFileSync('/sys/fs/cgroup/cpu.max', 'utf8').trim().split(' ');
  const memoryLimit = readFileSync('/sys/fs/cgroup/memory.max', 'utf8').trim();
  assert.ok(quota === 'max' ? true : Number(quota) / Number(period) >= 2, 'Lab needs at least two CPU equivalents');
  assert.ok(memoryLimit === 'max' || Number(memoryLimit) >= 4 * 1024 ** 3, 'Lab needs at least 4 GiB RAM');
  assert.ok(Number(readFileSync('/sys/fs/cgroup/memory.current')) < 4 * 1024 ** 3, 'Initial memory guard');
  assert.match(command(k6, ['version']), new RegExp('^k6 v' + K6_VERSION.replaceAll('.', '\\.') + '\\b'));
  await verifyPorts();
  const out = await mkdtemp(join(scratch, 'ami05-run-'));
  console.log('Private run directory: ' + out);
  const image = command('docker', ['image', 'inspect', '--format', '{{.Id}}', 'postgres:17-alpine']);
  assert.match(image, /^sha256:[a-f0-9]{64}$/);
  container = command('docker', ['run', '--pull=never', '--rm', '-d', '--name', containerName,
    '--label', 'ami108.lab=ami05', '--tmpfs', '/var/lib/postgresql/data:rw,size=128m',
    '-e', 'POSTGRES_USER=' + LAB_DB_USER, '-e', 'POSTGRES_PASSWORD',
    '-p', '127.0.0.1:' + LAB_DB_PORT + ':5432', image], { env: { ...baseEnv, POSTGRES_PASSWORD: password } });
  assert.match(container, /^[a-f0-9]{64}$/);
  const inspect = JSON.parse(command('docker', ['inspect', container]))[0];
  assert.equal(inspect.Id, container);
  assert.equal(inspect.Config.Labels['ami108.lab'], 'ami05');
  assert.equal(inspect.Name, '/' + containerName);
  assert.deepEqual(inspect.NetworkSettings.Ports['5432/tcp'], [{ HostIp: '127.0.0.1', HostPort: String(LAB_DB_PORT) }]);
  assert.match(inspect.HostConfig.Tmpfs['/var/lib/postgresql/data'], /size=128m/);
  let databaseVersion;
  for (let i = 0; i < 25; i++) {
    try { databaseVersion = psql('postgres', "SELECT current_setting('server_version');"); break; }
    catch { await delay(250); }
  }
  assert.ok(databaseVersion?.startsWith('17.'), 'Disposable PostgreSQL 17 not ready');
  writeFileSync(join(out, 'run.json'), JSON.stringify({
    commit: command('git', ['rev-parse', 'HEAD']), node: process.version,
    pnpm: command('pnpm', ['--version']), python: command(join(root, 'services/ai/.venv/bin/python'), ['--version']),
    k6: command(k6, ['version']), postgres: databaseVersion, postgresImage: image,
    cases, cpuQuota: [quota, period], memoryLimit, freeMiB: freeMiB(),
  }, null, 2));
  assert.ok(freeMiB() >= 120, 'Disk guard after Docker startup');
  for (const profile of cases) await caseRun(profile, out);
} finally {
  await cleanup();
}
