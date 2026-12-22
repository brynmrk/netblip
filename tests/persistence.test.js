import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { saveResult, loadHistory, clearHistory } from '../src/history.js';
import { mutate, readBounded, replaceJson, HISTORY_LIMIT, CACHE_LIMIT } from '../src/persistence.js';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'netblip-persistence-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'history.json');
}

test('corrupt and non-array history is preserved', t => {
  const path = fixture(t);
  for (const raw of ['[', '{}', 'null']) {
    writeFileSync(path, raw);
    assert.deepEqual(loadHistory(path), []);
    assert.throws(() => saveResult({ download: 1 }, path));
    assert.equal(readFileSync(path, 'utf8'), raw);
  }
  clearHistory(path);
  assert.deepEqual(loadHistory(path), []);
});

test('contention rejects append and clear without losing entries', t => {
  const path = fixture(t);
  saveResult({ id: 1 }, path);
  mutate(path, () => {
    assert.throws(() => saveResult({ id: 2 }, path), /busy/);
    assert.throws(() => clearHistory(path), /busy/);
    assert.equal(loadHistory(path)[0].id, 1);
  });
  saveResult({ id: 2 }, path);
  assert.deepEqual(loadHistory(path).map(row => row.id), [1, 2]);
  assert.equal(existsSync(path + '.netblip-lock'), false);
});

test('history input and output bounds preserve original bytes and unrestricted reads', t => {
  const path = fixture(t);
  const raw = JSON.stringify(['x'.repeat(HISTORY_LIMIT)]);
  writeFileSync(path, raw);
  assert.equal(loadHistory(path)[0].length, HISTORY_LIMIT);
  assert.throws(() => saveResult({ id: 1 }, path), /limit/);
  assert.equal(readFileSync(path, 'utf8'), raw);
  clearHistory(path);
  assert.throws(() => saveResult({ text: 'x'.repeat(HISTORY_LIMIT) }, path), /limit/);
  assert.equal(readFileSync(path, 'utf8'), '[]');
});

test('bounded cache reads and replacements reject excess bytes', t => {
  const path = fixture(t);
  writeFileSync(path, 'x'.repeat(CACHE_LIMIT + 1));
  assert.throws(() => readBounded(path, CACHE_LIMIT), /limit/);
  assert.throws(() => mutate(path, target => replaceJson(target, { token: 'x'.repeat(CACHE_LIMIT) }, CACHE_LIMIT)), /limit/);
  assert.equal(readFileSync(path).length, CACHE_LIMIT + 1);
});

test('stale lock is not stolen automatically', t => {
  const path = fixture(t);
  writeFileSync(path + '.netblip-lock', '{"pid":0,"createdAt":0}');
  assert.throws(() => saveResult({ id: 1 }, path), /busy/);
  assert.equal(existsSync(path), false);
  assert.equal(existsSync(path + '.netblip-lock'), true);
});

test('subprocess lock excludes append and clear; killed owner leaves recoverable state', { timeout: 8000 }, async t => {
  const { fork } = await import('node:child_process');
  const { once } = await import('node:events');
  const { fileURLToPath } = await import('node:url');
  const path = fixture(t);
  saveResult({ id: 0 }, path);
  const child = fork(fileURLToPath(new URL('./fixtures/persistence-worker.mjs', import.meta.url)), [path], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  const exited = once(child, 'exit');
  t.after(async () => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); await exited; });
  const [message] = await once(child, 'message');
  assert.equal(message, 'before-rename');
  assert.throws(() => saveResult({ id: 1 }, path), /busy/);
  assert.throws(() => clearHistory(path), /busy/);
  assert.deepEqual(loadHistory(path).map(row => row.id), [0]);
  child.kill('SIGKILL');
  await exited;
  assert.deepEqual(loadHistory(path).map(row => row.id), [0]);
  assert.throws(() => saveResult({ id: 1 }, path), /busy/);
  rmSync(path + '.netblip-lock');
  saveResult({ id: 1 }, path);
  assert.deepEqual(loadHistory(path).map(row => row.id), [0, 1]);
});

test('injected rename failure preserves original and cleans temporary file', async t => {
  const { default: fs } = await import('node:fs');
  const { syncBuiltinESMExports } = await import('node:module');
  const path = fixture(t);
  saveResult({ id: 0 }, path);
  const original = fs.renameSync;
  fs.renameSync = () => { throw new Error('injected rename failure'); };
  syncBuiltinESMExports();
  try {
    assert.throws(() => saveResult({ id: 1 }, path), /injected rename failure/);
  } finally {
    fs.renameSync = original;
    syncBuiltinESMExports();
  }
  assert.deepEqual(loadHistory(path).map(row => row.id), [0]);
  assert.deepEqual(fs.readdirSync(join(path, '..')), ['history.json']);
});
