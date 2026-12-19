import fs from 'fs';
import { syncBuiltinESMExports } from 'module';
import { homedir } from 'os';
import { join, resolve } from 'path';

if (process.env.NETBLIP_TEST_NO_GLOBAL_CRYPTO === '1') {
  // Simulate Node 18 ESM environments without a global Web Crypto binding.
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });
}

let downloadSent = false;
let uploadCount = 0;

if (process.env.NETBLIP_TEST_FAST_TIMERS === '1') {
  const realSetTimeout = global.setTimeout;
  global.setTimeout = (callback, _delay, ...args) => realSetTimeout(callback, 0, ...args);
}

if (
  process.env.NETBLIP_TEST_ISOLATE_HOME_STATE === '1'
  || process.env.NETBLIP_TEST_HIDE_DEFAULT_HISTORY === '1'
) {
  const netblipDir = resolve(join(homedir(), '.netblip'));
  const tokenCachePath = resolve(join(netblipDir, 'fast-token-cache.json'));
  const defaultHistoryPath = resolve(join(homedir(), '.netblip', 'history.json'));
  const realExistsSync = fs.existsSync;
  const realWriteFileSync = fs.writeFileSync;
  fs.existsSync = (path) => {
    const resolvedPath = resolve(String(path));
    if (
      process.env.NETBLIP_TEST_ISOLATE_HOME_STATE === '1'
      && resolvedPath === tokenCachePath
    ) return false;
    if (
      process.env.NETBLIP_TEST_ISOLATE_HOME_STATE === '1'
      && resolvedPath === netblipDir
    ) return true;
    if (
      process.env.NETBLIP_TEST_HIDE_DEFAULT_HISTORY === '1'
      && resolvedPath === defaultHistoryPath
    ) return false;
    return realExistsSync(path);
  };
  fs.writeFileSync = (path, ...args) => {
    if (
      process.env.NETBLIP_TEST_ISOLATE_HOME_STATE === '1'
      && resolve(String(path)) === tokenCachePath
    ) return;
    return realWriteFileSync(path, ...args);
  };
  syncBuiltinESMExports();
}

global.fetch = async (url, options = {}) => {
  const href = String(url);

  if (href === 'https://fast.com/') {
    return {
      ok: true,
      status: 200,
      text: async () => '<script src="/app-abc123.js"></script>',
    };
  }
  if (href === 'https://fast.com/app-abc123.js') {
    return {
      ok: true,
      status: 200,
      text: async () => 'token: "token123"',
    };
  }
  if (href.startsWith('https://api.fast.com/')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        targets: [
          { name: 'test-target', url: 'https://test.nflxvideo.net/file' },
        ],
      }),
    };
  }
  if (href.includes('nflxvideo.net') && options.headers?.Range) {
    return {
      ok: true,
      status: 206,
      arrayBuffer: async () => new ArrayBuffer(1),
    };
  }
  if (href.includes('nflxvideo.net')) {
    downloadSent = false;
    return {
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: async () => {
            if (downloadSent) return { done: true };
            downloadSent = true;
            return { done: false, value: new Uint8Array(100) };
          },
        }),
      },
    };
  }
  if (href.includes('__down?bytes=0')) {
    return { ok: true, status: 200 };
  }
  if (href.includes('__down?bytes=25000000')) {
    downloadSent = false;
    return {
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: async () => {
            if (downloadSent) return { done: true };
            downloadSent = true;
            return { done: false, value: new Uint8Array(100) };
          },
        }),
      },
    };
  }
  if (href.endsWith('/__up')) {
    uploadCount++;
    const stopAfter = Number(process.env.NETBLIP_TEST_STOP_AFTER_UPLOADS);
    if (stopAfter > 0 && uploadCount === stopAfter) {
      // This accelerated fixture tests the handler, not OS signal delivery.
      // Emit once synchronously in the scheduled callback to avoid queued OS signals after cleanup.
      setImmediate(() => {
        process.emit('SIGINT');
      });
    }
    return { ok: true, status: 200 };
  }

  throw new Error(`Unexpected fetch: ${href}`);
};
