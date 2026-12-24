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

test('Windows lock creation retries transient EPERM and preserves persistent failures', { skip: process.platform !== 'win32' }, async t => {
  const { default: fs } = await import('node:fs');
  const { syncBuiltinESMExports } = await import('node:module');
  const path = fixture(t);
  const original = fs.openSync;
  let failures = 2;
  let calls = 0;
  fs.openSync = (target, flags, ...args) => {
    if (String(target).endsWith('.netblip-lock') && flags === 'wx') {
      calls++;
      if (failures-- > 0) throw Object.assign(new Error('injected lock denial'), { code: 'EPERM' });
    }
    return original(target, flags, ...args);
  };
  syncBuiltinESMExports();
  try {
    saveResult({ id: 1 }, path);
    assert.equal(calls, 3);
    assert.deepEqual(loadHistory(path).map(row => row.id), [1]);
    calls = 0;
    failures = 20;
    assert.throws(() => saveResult({ id: 2 }, path), { code: 'EPERM' });
    assert.equal(calls, 10);
    assert.deepEqual(loadHistory(path).map(row => row.id), [1]);
    assert.equal(existsSync(path + '.netblip-lock'), false);
  } finally { fs.openSync = original; syncBuiltinESMExports(); }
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

test('successful subprocess writers preserve all acknowledged entries', { timeout: 10000 }, async t => {
  const { spawn } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const path = fixture(t);
  const worker = fileURLToPath(new URL('./fixtures/persistence-append.mjs', import.meta.url));
  const ids = Array.from({ length: 16 }, (_, id) => id);
  const children = ids.map(id => spawn(process.execPath, [worker, path, String(id)], { stdio: ['ignore', 'pipe', 'pipe'] }));
  t.after(() => { for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  const results = await Promise.all(children.map(child => new Promise((resolve, reject) => {
    let output = '';
    let stderr = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', code => resolve({ code, output: output.trim(), stderr: stderr.trim() }));
  })));
  const acknowledged = ids.filter(id => results[id].code === 0);
  assert.ok(acknowledged.length > 0);
  for (const id of ids) {
    const { code, output, stderr } = results[id];
    assert.deepEqual({ code, output }, acknowledged.includes(id) ? { code: 0, output: 'saved' } : { code: 2, output: 'busy' }, 'worker ' + id + ': ' + stderr);
  }
  assert.deepEqual(loadHistory(path).map(row => row.id).sort((a, b) => a - b), acknowledged);
  for (const id of ids.filter(id => !acknowledged.includes(id))) saveResult({ id }, path);
  assert.deepEqual(loadHistory(path).map(row => row.id).sort((a, b) => a - b), ids);
});

for (const method of ['writeFileSync', 'fsyncSync']) {
  test('injected ' + method + ' failure preserves history and releases lock', async t => {
    const { default: fs } = await import('node:fs');
    const { syncBuiltinESMExports } = await import('node:module');
    const path = fixture(t);
    saveResult({ id: 0 }, path);
    const original = fs[method];
    let calls = 0;
    fs[method] = (...args) => {
      if (method === 'writeFileSync' && ++calls === 1) return original(...args);
      throw new Error('injected persistence fault');
    };
    syncBuiltinESMExports();
    try { assert.throws(() => saveResult({ id: 1 }, path), /injected persistence fault/); }
    finally { fs[method] = original; syncBuiltinESMExports(); }
    assert.deepEqual(loadHistory(path).map(row => row.id), [0]);
    assert.deepEqual(fs.readdirSync(join(path, '..')), ['history.json']);
    saveResult({ id: 2 }, path);
    assert.deepEqual(loadHistory(path).map(row => row.id), [0, 2]);
  });
}

test('invalid UTF-8 and non-finite history numbers survive rejected append byte-for-byte', t => {
  const path = fixture(t);
  for (const raw of [Buffer.from([91, 34, 255, 34, 93]), Buffer.from('[{"value":1e400}]')]) {
    writeFileSync(path, raw);
    assert.equal(loadHistory(path).length, 1);
    assert.throws(() => saveResult({ id: 1 }, path));
    assert.deepEqual(readFileSync(path), raw);
    assert.equal(existsSync(path + '.netblip-lock'), false);
  }
});

test('reserved mutation targets cannot overwrite sidecars or temporary files', t => {
  const path = fixture(t);
  for (const name of ['history.json.netblip-lock', 'history.json.NETBLIP-LOCK', '.netblip-12345678-1234-1234-1234-123456789abc.tmp']) {
    const target = join(path, '..', name);
    writeFileSync(target, '[1]');
    assert.deepEqual(loadHistory(target), [1]);
    assert.throws(() => saveResult({ id: 1 }, target), /Reserved/);
    assert.throws(() => clearHistory(target), /Reserved/);
    assert.equal(readFileSync(target, 'utf8'), '[1]');
  }
});

test('hard-linked history rejects mutations without changing either name', async t => {
  const { linkSync } = await import('node:fs');
  const path = fixture(t);
  const alias = join(path, '..', 'alias.json');
  writeFileSync(path, '[1]');
  linkSync(path, alias);
  assert.throws(() => saveResult({ id: 2 }, path), /single-link/);
  assert.throws(() => clearHistory(alias), /single-link/);
  assert.equal(readFileSync(path, 'utf8'), '[1]');
  assert.equal(readFileSync(alias, 'utf8'), '[1]');
});

test('injected access denial preserves history and releases lock', async t => {
  const { default: fs } = await import('node:fs');
  const { syncBuiltinESMExports } = await import('node:module');
  const path = fixture(t);
  writeFileSync(path, '[1]');
  const original = fs.openSync;
  fs.openSync = (target, flags, ...args) => {
    if (typeof flags === 'number' && String(target).endsWith('history.json')) throw Object.assign(new Error('injected access denial'), { code: 'EACCES' });
    return original(target, flags, ...args);
  };
  syncBuiltinESMExports();
  try { assert.throws(() => saveResult({ id: 2 }, path), /access denial/); }
  finally { fs.openSync = original; syncBuiltinESMExports(); }
  assert.equal(readFileSync(path, 'utf8'), '[1]');
  assert.equal(existsSync(path + '.netblip-lock'), false);
});

test('symlink history rejects mutations without changing the referent', async t => {
  const { symlinkSync } = await import('node:fs');
  const path = fixture(t);
  const alias = join(path, '..', 'alias.json');
  writeFileSync(path, '[1]');
  try { symlinkSync(path, alias, 'file'); }
  catch (error) {
    if (process.platform !== 'win32' || !['EPERM', 'EACCES'].includes(error.code)) throw error;
    // Windows without symlink privilege: inject the same lstat classification.
    const { default: fs } = await import('node:fs');
    const { syncBuiltinESMExports } = await import('node:module');
    const original = fs.lstatSync;
    fs.lstatSync = (target, ...args) => String(target).endsWith('alias.json')
      ? { isFile: () => false, nlink: 1 } : original(target, ...args);
    syncBuiltinESMExports();
    try {
      assert.throws(() => saveResult({ id: 2 }, alias), /single-link/);
      assert.throws(() => clearHistory(alias), /single-link/);
    } finally { fs.lstatSync = original; syncBuiltinESMExports(); }
    assert.equal(readFileSync(path, 'utf8'), '[1]');
    return;
  }
  assert.throws(() => saveResult({ id: 2 }, alias), /single-link/);
  assert.throws(() => clearHistory(alias), /single-link/);
  assert.equal(readFileSync(path, 'utf8'), '[1]');
  assert.equal(readFileSync(alias, 'utf8'), '[1]');
});

test('reader sees complete old and new snapshots across replacement', async t => {
  const { default: fs } = await import('node:fs');
  const { syncBuiltinESMExports } = await import('node:module');
  const path = fixture(t);
  saveResult({ id: 0 }, path);
  const original = fs.renameSync;
  let observed = 0;
  fs.renameSync = (from, to) => {
    assert.deepEqual(loadHistory(path).map(row => row.id), [0]);
    assert.deepEqual(JSON.parse(readFileSync(from, 'utf8')).map(row => row.id), [0, 1]);
    original(from, to);
    assert.deepEqual(loadHistory(path).map(row => row.id), [0, 1]);
    observed++;
  };
  syncBuiltinESMExports();
  try { saveResult({ id: 1 }, path); }
  finally { fs.renameSync = original; syncBuiltinESMExports(); }
  assert.equal(observed, 1);
});
