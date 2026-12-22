import { describe, it, beforeEach, afterEach } from 'node:test';
import { expect, each, fn, spyOn, clearMocks, restoreMocks, restoreGlobals } from './fixtures/native-helpers.js';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  CDN_URL,
  fastHomepage,
  fastBundle,
  fastTargets,
  fastRejected,
  fastRange,
} from './fixtures/fast-provider.js';

describe('Fast.com token recovery and fallback', () => {
  const originalHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  let cacheHome;
  let tokenPath;

  beforeEach(() => {
    cacheHome = mkdtempSync(join(tmpdir(), 'netblip-fast-token-'));
    tokenPath = join(cacheHome, '.netblip', 'fast-token-cache.json');
    process.env.HOME = cacheHome;
    process.env.USERPROFILE = cacheHome;
    spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(originalHome)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    restoreGlobals();
    restoreMocks();
    rmSync(cacheHome, { recursive: true, force: true });
  });

  function storeToken(token, savedAt = Date.now()) {
    mkdirSync(join(cacheHome, '.netblip'), { recursive: true });
    writeFileSync(tokenPath, JSON.stringify({ token, savedAt }));
  }

  function cachedToken() {
    return existsSync(tokenPath) ? JSON.parse(readFileSync(tokenPath, 'utf8')).token : null;
  }

  async function resolveFast() {
    const { resolveProvider } = await import('../src/providers.js');
    return resolveProvider('fast');
  }

  it('refreshes a revoked token even when the cache is fresh', async () => {
    storeToken('revokedToken');
    const apiTokens = [];
    global.fetch = fn(async (url) => {
      const href = String(url);
      if (href === 'https://fast.com/') return fastHomepage();
      if (href.endsWith('/app-abc123.js')) return fastBundle('replacementToken');
      if (href.startsWith('https://api.fast.com/')) {
        const token = new URL(href).searchParams.get('token');
        apiTokens.push(token);
        return token === 'revokedToken' ? fastRejected(403) : fastTargets();
      }
      if (href === CDN_URL) return fastRange();
      throw new Error(`Unexpected URL: ${href}`);
    });

    const provider = await resolveFast();
    expect(provider.provider).toBe('fast');
    expect(provider.downloadUrl).toBe(CDN_URL);
    expect(provider.uploadUrl).toBe('https://speed.cloudflare.com/__up');
    expect(provider._uploadNote).toContain('upload measured via Cloudflare');
    expect(apiTokens).toEqual(['revokedToken', 'replacementToken']);
    expect(global.fetch.mock.calls.filter(([url]) => url === 'https://fast.com/')).toHaveLength(1);
    expect(cachedToken()).toBe('replacementToken');
  });

  it('recovers after stale-cache fallback is rejected, without looping', async () => {
    storeToken('staleToken', Date.now() - 48 * 60 * 60 * 1000);
    let scrapeCount = 0;
    const apiTokens = [];
    global.fetch = fn(async (url) => {
      const href = String(url);
      if (href === 'https://fast.com/') {
        scrapeCount++;
        if (scrapeCount === 1) throw new Error('fast.com temporarily unreachable');
        return fastHomepage();
      }
      if (href.endsWith('/app-abc123.js')) return fastBundle('newToken');
      if (href.startsWith('https://api.fast.com/')) {
        const token = new URL(href).searchParams.get('token');
        apiTokens.push(token);
        return token === 'staleToken' ? fastRejected(401) : fastTargets();
      }
      if (href === CDN_URL) return fastRange();
      throw new Error(`Unexpected URL: ${href}`);
    });

    const provider = await resolveFast();
    expect(provider.provider).toBe('fast');
    expect(scrapeCount).toBe(2);
    expect(apiTokens).toEqual(['staleToken', 'newToken']);
    expect(cachedToken()).toBe('newToken');
  });

  it('retries a freshly scraped token rejected by the API exactly once', async () => {
    let scrapeCount = 0;
    const apiTokens = [];
    global.fetch = fn(async (url) => {
      const href = String(url);
      if (href === 'https://fast.com/') return fastHomepage();
      if (href.endsWith('/app-abc123.js')) {
        scrapeCount++;
        return fastBundle(scrapeCount === 1 ? 'badNewToken' : 'goodNewToken');
      }
      if (href.startsWith('https://api.fast.com/')) {
        const token = new URL(href).searchParams.get('token');
        apiTokens.push(token);
        return token === 'badNewToken' ? fastRejected(403) : fastTargets();
      }
      if (href === CDN_URL) return fastRange();
      throw new Error(`Unexpected URL: ${href}`);
    });

    const provider = await resolveFast();
    expect(provider.provider).toBe('fast');
    expect(apiTokens).toEqual(['badNewToken', 'goodNewToken']);
    expect(scrapeCount).toBe(2);
    expect(cachedToken()).toBe('goodNewToken');
  });

  it('falls back to Cloudflare after a second rejection and clears the rejected cache', async () => {
    storeToken('badCachedToken');
    const apiTokens = [];
    global.fetch = fn(async (url) => {
      const href = String(url);
      if (href === 'https://fast.com/') return fastHomepage();
      if (href.endsWith('/app-abc123.js')) return fastBundle('alsoBadToken');
      if (href.startsWith('https://api.fast.com/')) {
        apiTokens.push(new URL(href).searchParams.get('token'));
        return fastRejected(403);
      }
      throw new Error(`Unexpected URL: ${href}`);
    });

    const provider = await resolveFast();
    expect(provider.provider).toBe('cloudflare');
    expect(provider._providerFallback).toBe(true);
    expect(provider._uploadNote).toContain('all measurements via Cloudflare');
    expect(apiTokens).toEqual(['badCachedToken', 'alsoBadToken']);
    expect(global.fetch.mock.calls.filter(([url]) => url === 'https://fast.com/')).toHaveLength(1);
    expect(existsSync(tokenPath)).toBe(false);
  });

  it('preserves a newer cache when an older token is rejected', async () => {
    storeToken('oldToken');
    global.fetch = fn(async (url) => {
      if (String(url).startsWith('https://api.fast.com/')) {
        storeToken('newerToken');
        return fastRejected(403);
      }
      if (url === 'https://fast.com/') throw new Error('refresh unavailable');
      throw new Error('Unexpected URL');
    });
    const provider = await resolveFast();
    expect(provider.provider).toBe('cloudflare');
    expect(cachedToken()).toBe('newerToken');
  });

  it('does not rescrape or invalidate cache on transient HTTP 503 failures', async () => {
    storeToken('goodCachedToken');
    global.fetch = fn(async (url) => {
      if (String(url).startsWith('https://api.fast.com/')) {
        return { ok: false, status: 503 };
      }
      throw new Error('Unexpected scrape on a transient API failure');
    });

    const provider = await resolveFast();
    expect(provider.provider).toBe('cloudflare');
    expect(provider._providerFallback).toBe(true);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(cachedToken()).toBe('goodCachedToken');
  });

  each([
    ['missing bundle', fastHomepage(), null],
    ['malformed homepage', { ok: true, status: 200, text: async () => '<html></html>' }, null],
    ['malformed bundle', fastHomepage(), { ok: true, status: 200, text: async () => 'no token here' }],
  ])('falls back cleanly on a %s', async (_name, homeResponse, bundleResponse) => {
    global.fetch = fn(async (url) => {
      const href = String(url);
      if (href === 'https://fast.com/') return homeResponse;
      if (href.endsWith('/app-abc123.js') && bundleResponse) return bundleResponse;
      throw new Error(`Unexpected URL: ${href}`);
    });

    const provider = await resolveFast();
    expect(provider.provider).toBe('cloudflare');
    expect(provider._providerFallback).toBe(true);
    expect(existsSync(tokenPath)).toBe(false);
    expect(global.fetch.mock.calls.filter(([url]) => String(url).startsWith('https://api.fast.com/')))
      .toHaveLength(0);
  });

  each([
    ['missing targets', { ok: true, status: 200, json: async () => ({}) }],
    ['empty targets', fastTargets([])],
    ['invalid targets', { ok: true, status: 200, json: async () => ({ targets: {} }) }],
    ['invalid JSON', { ok: true, status: 200, json: async () => { throw new SyntaxError('invalid json'); } }],
  ])('does not cache a token when the API returns %s', async (_name, apiResponse) => {
    global.fetch = fn(async (url) => {
      const href = String(url);
      if (href === 'https://fast.com/') return fastHomepage();
      if (href.endsWith('/app-abc123.js')) return fastBundle('notVerifiedToken');
      if (href.startsWith('https://api.fast.com/')) return apiResponse;
      throw new Error(`Unexpected URL: ${href}`);
    });

    const provider = await resolveFast();
    expect(provider.provider).toBe('cloudflare');
    expect(provider._providerFallback).toBe(true);
    expect(existsSync(tokenPath)).toBe(false);
    expect(global.fetch.mock.calls.filter(([url]) => url === 'https://fast.com/')).toHaveLength(1);
  });

  it('rejects an unsafe CDN target URL instead of probing it', async () => {
    const maliciousUrl = 'https://example.nflxvideo.net.evil.invalid/range';
    global.fetch = fn(async (url) => {
      const href = String(url);
      if (href === 'https://fast.com/') return fastHomepage();
      if (href.endsWith('/app-abc123.js')) return fastBundle('validToken');
      if (href.startsWith('https://api.fast.com/')) return fastTargets([{ url: maliciousUrl }]);
      throw new Error(`Unexpected or unsafe network request: ${href}`);
    });

    const provider = await resolveFast();
    expect(provider.provider).toBe('cloudflare');
    expect(provider._providerFallback).toBe(true);
    expect(global.fetch.mock.calls.map(([url]) => url)).not.toContain(maliciousUrl);
  });

  it('does not silently fall back after cancellation during token refresh', async () => {
    storeToken('revokedToken');
    const controller = new AbortController();
    global.fetch = fn(async (url) => {
      const href = String(url);
      if (href.startsWith('https://api.fast.com/')) return fastRejected(401);
      if (href === 'https://fast.com/') {
        controller.abort();
        return fastHomepage();
      }
      throw new Error(`Unexpected URL: ${href}`);
    });

    const { resolveProvider } = await import('../src/providers.js');
    await expect(resolveProvider('fast', { signal: controller.signal }))
      .rejects.toMatchObject({ code: 'NETBLIP_ABORTED', stage: 'provider' });
    expect(console.warn.mock.calls.some(([message]) => String(message).includes('falling back to Cloudflare')))
      .toBe(false);
  });
});
