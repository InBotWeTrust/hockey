import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const workflow = readFileSync(join(root, '.github/workflows/deploy-dev.yml'), 'utf8');
const step = workflow.split('      - name: Smoke test staging\n        run: |\n')[1]
  .split('\n  reset-amateur-only:')[0].replace(/^ {10}/gm, '');

function run(scenario) {
  const dir = mkdtempSync(join(tmpdir(), 'hockey-smoke-test-'));
  const calls = join(dir, 'calls.json');
  writeFileSync(join(dir, 'sleep'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  writeFileSync(join(dir, 'curl'), `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2), url = args.at(-1);
const callsPath = process.env.SMOKE_TEST_CALLS;
const calls = fs.existsSync(callsPath) ? JSON.parse(fs.readFileSync(callsPath)) : [];
calls.push({ url, args });
fs.writeFileSync(callsPath, JSON.stringify(calls));
const scenario = process.env.SMOKE_TEST_SCENARIO;
const isJs = url.endsWith('.js');
const jsAttempt = calls.filter(call => call.url.endsWith('.js')).length;
let body = url.endsWith('/api/health') ? JSON.stringify({ ok: scenario !== 'unhealthy' })
  : isJs ? 'Код доступа; Тестовый вход' : '<script src="/assets/index-test.js"></script>';
let status = 0;
if (isJs && scenario === 'partial' && jsAttempt === 1) { body = 'partial'; status = 28; }
if (isJs && scenario === 'persistent') { status = 28; }
if (isJs && scenario === 'missing') { body = 'Код доступа'; }
if (isJs && scenario === 'partial-then-missing') {
  if (jsAttempt === 1) status = 28;
  else body = 'unrelated frontend';
}
const outputFlag = args.findIndex(arg => arg === '--output' || arg === '-o');
if (outputFlag >= 0) fs.writeFileSync(args[outputFlag + 1], body);
else process.stdout.write(body);
process.exit(status);
`, { mode: 0o755 });
  try {
    const result = spawnSync('bash', ['-e', '-c', step], {
      cwd: root,
      encoding: 'utf8',
      timeout: 5000,
      env: { ...process.env, PATH: dir + ':' + process.env.PATH,
        HEALTH_URL: 'https://staging.invalid/api/health',
        SMOKE_TEST_CALLS: calls, SMOKE_TEST_SCENARIO: scenario },
    });
    return { ...result, calls: JSON.parse(readFileSync(calls, 'utf8')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('accepts a healthy API and complete development frontend', () => {
  const result = run('success');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Staging frontend smoke test passed/);
});

test('recovers after a partially downloaded JavaScript response times out', () => {
  const result = run('partial');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.calls.filter(call => call.url.endsWith('.js')).length, 2);
});

test('never accepts a partial response even if it contains both expected labels', () => {
  const result = run('persistent');
  assert.notEqual(result.status, 0);
  assert.doesNotMatch(result.stdout, /Staging frontend smoke test passed/);
  assert.ok(result.calls.filter(call => call.url.endsWith('.js')).length <= 3);
});

test('does not combine an interrupted response with the next response', () => {
  const result = run('partial-then-missing');
  assert.notEqual(result.status, 0);
  assert.doesNotMatch(result.stdout, /Staging frontend smoke test passed/);
});

test('rejects a complete frontend missing the development login', () => {
  const result = run('missing');
  assert.notEqual(result.status, 0);
});

test('does not check the frontend when the API remains unhealthy', () => {
  const result = run('unhealthy');
  assert.notEqual(result.status, 0);
  assert.equal(result.calls.filter(call => call.url.endsWith('.js')).length, 0);
});
