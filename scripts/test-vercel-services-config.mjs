// Fail-closed Vercel Services routing guard, independent of a Vercel login.
// This verifies only repository configuration; it is NOT a deployment smoke test.
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const config = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8'));
const services = config.services;
assert.deepEqual(Object.keys(services).sort(), ['ai', 'api', 'web']);
const { git, ...permanentConfig } = config;
assert.deepEqual(Object.keys(permanentConfig).sort(), ['$schema', 'rewrites', 'services']);
const reviewBranches = ['integration/ami-observability-performance', 'ami-06/sql-profiling', 'ami-07/redis-cache-lab', 'ami-08/operations-iam-lab', 'ami-09/terraform-mock-plan', 'ami-10/kind-integration-lab', 'ami-12/embeddings-pgvector-rag', 'ami-13/langchain-evaluation', 'ami-14/langgraph-workflow', 'docs/final-engineering-review'];
const currentBranch = process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF_NAME;
assert.deepEqual(git, { deploymentEnabled: Object.fromEntries(reviewBranches.map(branch => [branch, false])) });
if (currentBranch && reviewBranches.includes(currentBranch)) {
  assert.equal(git.deploymentEnabled[currentBranch], false);
}
for (const [name, expectedRoot] of [['web', 'apps/web'], ['api', 'apps/api'], ['ai', 'services/ai']]) {
  const service = services[name];
  assert.equal(service.root, expectedRoot);
  assert.ok(existsSync(resolve(root, expectedRoot)), name + ' must be a real directory');
  assert.ok(!('routePrefix' in service), 'Do not use legacy prefix routing');
}
assert.equal(services.web.framework, 'nextjs');
assert.equal(services.api.framework, 'nestjs');
// Vercel Services pnpm workspace: dist/main.js flattened to /var/task/main.js
// at runtime loses module resolution for reflect-metadata and Nest dependencies.
// Keep the source entrypoint rooted in apps/api so its dependency links are traced.
assert.equal(services.api.entrypoint, 'src/server.cjs');
assert.equal(services.api.outputDirectory, '.');
assert.ok(existsSync(resolve(root, 'apps/api/src/main.ts')));
assert.ok(existsSync(resolve(root, 'apps/api/src/server.cjs')));
assert.match(readFileSync(resolve(root, 'apps/api/src/server.cjs'), 'utf8'), /require\('\.\.\/dist\/main\.js'\)/);

// The asset route accepts only the current session's scene; files must stay in
// the private NestJS function bundle, not in Web/public or a public rewrite.
// Dynamic fs paths are not discovered automatically by Node File Trace.
assert.deepEqual(services.api.functions, {
  'src/server.cjs': { includeFiles: 'assets/scenes/*.png' },
}, 'NestJS must bundle scene assets for hosted runtime access');
const sceneDirectory = resolve(root, 'apps/api/assets/scenes');
const sceneNames = Array.from({ length: 12 }, (_, i) => `CENA-${String(i + 1).padStart(2, '0')}.png`);
assert.deepEqual(
  readdirSync(sceneDirectory).filter((name) => name.endsWith('.png')).sort(),
  sceneNames,
  'All 12 frozen scene images must be present, with no unexpected PNGs',
);
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');
for (const name of sceneNames) {
  assert.ok(readFileSync(resolve(sceneDirectory, name)).subarray(0, 8).equals(pngSignature), `${name} must be PNG`);
}


assert.equal(services.ai.framework, 'fastapi');
assert.equal(services.ai.entrypoint, 'app.main:app');
assert.deepEqual(services.web.bindings, [
  { type: 'service', service: 'api', format: 'url', env: 'API_URL' },
]);
assert.deepEqual(services.api.bindings, [
  { type: 'service', service: 'ai', format: 'url', env: 'AI_SERVICE_URL' },
]);
assert.equal(services.ai.bindings, undefined);
assert.deepEqual(config.rewrites, [
  { source: '/(.*)', destination: { service: 'web' } },
]);
assert.ok(!JSON.stringify(config).includes('AMI_DEV_PREVIEW'));
assert.ok(!JSON.stringify(config).includes('AMI_GROQ_API_KEY'));
assert.ok(!JSON.stringify(config).includes('AMI_METRICS_TOKEN'));
console.log('Vercel Services configuration: only Web is publicly routed; API/AI use private bindings.');
