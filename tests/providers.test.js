import { jest } from '@jest/globals';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

describe('resolveProvider', () => {
  let cacheHome;

  beforeEach(() => {
    jest.resetModules();
    cacheHome = mkdtempSync(join(tmpdir(), 'netblip-provider-test-'));
    jest.unstable_mockModule('os', () => ({ homedir: () => cacheHome }));
  });

  afterEach(() => {
    jest.unstable_unmockModule('os');
    rmSync(cacheHome, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  it('skips Fast targets whose probe returns an HTTP error', async () => {
    global.fetch = jest.fn(async (url) => {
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

  it('reports Cloudflare when a Fast test falls back completely', async () => {
    global.fetch = jest.fn(async (url) => {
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
    jest.spyOn(console, 'warn').mockImplementation(() => {});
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
});
