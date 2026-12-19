import { describe, it, beforeEach, afterEach } from 'node:test';
import { expect, each, fn, spyOn, clearMocks, restoreMocks, restoreGlobals } from './fixtures/native-helpers.js';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

describe('resolveProvider', () => {
  const originalHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  let cacheHome;

  beforeEach(() => {
    cacheHome = mkdtempSync(join(tmpdir(), 'netblip-provider-test-'));
    process.env.HOME = cacheHome;
    process.env.USERPROFILE = cacheHome;
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(originalHome)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    restoreGlobals();
    rmSync(cacheHome, { recursive: true, force: true });
    restoreMocks();
  });

  it('skips Fast targets whose probe returns an HTTP error', async () => {
    global.fetch = fn(async (url) => {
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
              { name: 'failing-target', url: 'https://bad.nflxvideo.net/file' },
              { name: 'working-target', url: 'https://good.nflxvideo.net/file' },
            ],
          }),
        };
      }
      if (href.includes('bad.nflxvideo.net')) {
        return {
          ok: false,
          status: 503,
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      if (href.includes('good.nflxvideo.net')) {
        return {
          ok: true,
          status: 206,
          arrayBuffer: async () => {
            await new Promise((resolve) => setTimeout(resolve, 20));
            return new ArrayBuffer(1);
          },
        };
      }

      throw new Error(`Unexpected fetch: ${href}`);
    });

    const { resolveProvider } = await import('../src/providers.js');
    const provider = await resolveProvider('fast');

    expect(provider.downloadUrl).toBe('https://good.nflxvideo.net/file');
  });

  it('times out if Fast.com response body never settles', async () => {
    global.fetch = fn(async () => ({
      ok: true,
      status: 200,
      text: () => new Promise(() => {}),
    }));

    const { resolveProvider } = await import('../src/providers.js');
    await expect(resolveProvider('fast', { timeoutMs: 15 }))
      .rejects.toMatchObject({ code: 'NETBLIP_TIMEOUT', stage: 'provider' });
    expect(global.fetch.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('does not fall back to Cloudflare after explicit provider cancellation', async () => {
    const controller = new AbortController();
    global.fetch = fn(() => new Promise(() => {}));

    const { resolveProvider } = await import('../src/providers.js');
    const request = resolveProvider('fast', {
      signal: controller.signal,
      timeoutMs: 1000,
    });
    // Let the provider stage enter its first fetch before aborting it.
    await Promise.resolve();
    controller.abort();

    await expect(request).rejects.toMatchObject({
      code: 'NETBLIP_ABORTED',
      stage: 'provider',
    });
  });

  it('falls back rather than selecting a CDN that ignores the Range header', async () => {
    const drain = fn();
    global.fetch = fn(async (url) => {
      const href = String(url);
      if (href === 'https://fast.com/') return {
        ok: true, text: async () => '<script src="/app-abc123.js"></script>',
      };
      if (href === 'https://fast.com/app-abc123.js') return {
        ok: true, text: async () => 'token: "token123"',
      };
      if (href.startsWith('https://api.fast.com/')) return {
        ok: true, json: async () => ({ targets: [{ url: 'https://bad.nflxvideo.net/file' }] }),
      };
      return { ok: true, status: 200, arrayBuffer: drain };
    });

    spyOn(console, 'warn').mockImplementation(() => {});
    const { resolveProvider } = await import('../src/providers.js');
    const provider = await resolveProvider('fast');
    expect(provider.provider).toBe('cloudflare');
    expect(provider._providerFallback).toBe(true);
    expect(drain).not.toHaveBeenCalled();
  });

  it('reports Cloudflare when a Fast test falls back completely', async () => {
    global.fetch = fn(async (url) => {
      const href = String(url);

      if (href === 'https://fast.com/') {
        throw new Error('fast.com is unavailable');
      }
      if (href.includes('__down?bytes=0')) {
        return { ok: true, status: 200 };
      }
      if (href.includes('__down?bytes=25000000')) {
        let sent = false;
        return {
          ok: true,
          status: 200,
          body: {
            getReader: () => ({
              read: async () => {
                if (sent) return { done: true };
                sent = true;
                return { done: false, value: new Uint8Array(100) };
              },
            }),
          },
        };
      }
      if (href.endsWith('/__up')) {
        return { ok: true, status: 200 };
      }

      throw new Error(`Unexpected fetch: ${href}`);
    });
    spyOn(console, 'warn').mockImplementation(() => {});
    const progressEvents = [];
    const historyPath = join(cacheHome, 'history.json');

    const { speedtest, loadHistory } = await import('../src/index.js');
    const result = await speedtest({
      provider: 'fast',
      latencySamples: 1,
      uploadSizeMB: 0.0001,
      saveHistory: true,
      historyFile: historyPath,
      onProgress: (event) => progressEvents.push(event),
    });

    expect(result.provider).toBe('cloudflare');
    expect(progressEvents.map((event) => event.provider)).toEqual([
      'cloudflare',
      'cloudflare',
      'cloudflare',
    ]);
    expect(loadHistory(historyPath)[0].provider).toBe('cloudflare');
  });
  it('preserves hard provider timeout when a valid CDN competes with a stalled candidate', async () => {
    let validProbe = false;
    let stalledSignal;
    global.fetch = fn(async (url, options) => {
      const href = String(url);
      if (href === 'https://fast.com/') return { ok: true, text: async () => '<script src="/app-abc123.js"></script>' };
      if (href === 'https://fast.com/app-abc123.js') return { ok: true, text: async () => 'token: "token123"' };
      if (href.startsWith('https://api.fast.com/')) return { ok: true, json: async () => ({ targets: [
        { url: 'https://good.nflxvideo.net/file?token=fixture' },
        { url: 'https://stall.nflxvideo.net/file' },
      ] }) };
      if (href.includes('good.nflxvideo.net')) {
        return { ok: true, status: 206, arrayBuffer: async () => { validProbe = true; return new ArrayBuffer(1); } };
      }
      stalledSignal = options.signal;
      return new Promise(() => {});
    });
    const { resolveProvider } = await import('../src/providers.js');
    await expect(resolveProvider('fast', { timeoutMs: 100 })).rejects.toMatchObject({
      code: 'NETBLIP_TIMEOUT', stage: 'provider',
    });
    expect(validProbe).toBe(true);
    expect(stalledSignal.aborted).toBe(true);
  });

});
