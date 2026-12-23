import { openSync, closeSync, readSync, writeFileSync, fsyncSync, renameSync, unlinkSync, mkdirSync, realpathSync, lstatSync, fstatSync, constants } from 'node:fs';
import { dirname, basename, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export const HISTORY_LIMIT = 16 * 1024 * 1024;
export const CACHE_LIMIT = 64 * 1024;

function regular(path) {
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.nlink !== 1) throw new Error('Persistence requires a regular, single-link file');
    return stat;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// Cooperative local-filesystem lock. Never automatically steal a lock:
// even a dead PID check cannot safely exclude PID reuse or a competing recovery.
export function mutate(path, operation, createParent = true) {
  const absolute = resolve(path);
  const name = basename(absolute).replace(/[. ]+$/, '');
  if (/\.netblip-lock$/i.test(name) || /^\.netblip-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/i.test(name)) {
    throw new Error('Reserved persistence filename; select another history path');
  }
  if (createParent) mkdirSync(dirname(absolute), { recursive: true, mode: 0o700 });
  let parent;
  try { parent = realpathSync(dirname(absolute)); }
  catch (error) {
    if (!createParent && error.code === 'ENOENT') return;
    throw error;
  }
  const target = join(parent, basename(absolute));
  const lock = target + '.netblip-lock';
  let fd;
  // Windows can briefly deny exclusive creation while another process removes
  // the sidecar. Retry only that transient error, with a strict time bound;
  // persistent permission failures remain visible to the caller.
  for (let attempt = 0; ; attempt++) {
    try { fd = openSync(lock, 'wx', 0o600); break; }
    catch (error) {
      if (error.code === 'EEXIST') throw new Error('Persistence busy: retry after the other writer finishes; see recovery documentation');
      if (process.platform !== 'win32' || error.code !== 'EPERM' || attempt === 9) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
  try {
    writeFileSync(fd, JSON.stringify({ pid: process.pid, createdAt: Date.now() }));
    regular(target);
    return operation(target);
  } finally {
    try { closeSync(fd); } finally { unlinkSync(lock); }
  }
}

export function readBounded(path, limit) {
  if (!regular(path)) return null;
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw new Error('Persistence file exceeds limit or is not regular');
    const buffer = Buffer.allocUnsafe(limit + 1);
    let size = 0;
    while (size < buffer.length) {
      const count = readSync(fd, buffer, size, buffer.length - size, null);
      if (!count) break;
      size += count;
    }
    if (size > limit) throw new Error('Persistence file exceeds limit');
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, size));
  } finally { closeSync(fd); }
}

export function replaceJson(path, value, limit) {
  const data = JSON.stringify(value, null, 2);
  if (Buffer.byteLength(data) > limit) throw new Error('Persistence result exceeds limit; archive history before retrying');
  const temp = join(dirname(path), '.netblip-' + randomUUID() + '.tmp');
  const fd = openSync(temp, 'wx', 0o600);
  let committed = false;
  try {
    try { writeFileSync(fd, data, 'utf8'); fsyncSync(fd); }
    finally { closeSync(fd); }
    renameSync(temp, path);
    committed = true;
  } finally {
    if (!committed) unlinkSync(temp);
  }
}

export function clearExisting(path) {
  mutate(path, target => {
    if (regular(target)) replaceJson(target, [], HISTORY_LIMIT);
  }, false);
}
