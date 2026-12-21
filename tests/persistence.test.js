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
