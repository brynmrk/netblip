/**
 * Provider definitions for netblip.
 *
 * Each provider resolves to a set of URLs used for latency, download, and upload tests.
 *
 * Built-in providers:
 *   cloudflare  — Cloudflare speed.cloudflare.com (default)
 *   fast        — Netflix fast.com CDN (download + latency only; upload falls back to Cloudflare)
 *
 * fast.com token cache:
 *   Token is cached to ~/.netblip/fast-token-cache.json with a 24h TTL.
 *   If live scraping fails, stale cache is used with a warning.
 *   If both fail, Cloudflare is used as full fallback.
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import { withNetworkTimeout, NetworkAbortError } from './network.js';
import { consumeOneByteRange } from './range.js';

const CLOUDFLARE = {
  provider:    'cloudflare',
  latencyUrl:  'https://speed.cloudflare.com/__down?bytes=0',
  downloadUrl: 'https://speed.cloudflare.com/__down?bytes=25000000',
  uploadUrl:   'https://speed.cloudflare.com/__up',
};

const TOKEN_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function getTokenCachePath() {
  return join(homedir(), '.netblip', 'fast-token-cache.json');
}

function ensureCacheDir() {
  const dir = join(homedir(), '.netblip');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

/**
 * Read cached token from disk. Returns null if missing, expired, or corrupt.
 * @param {boolean} [ignoreExpiry=false] - If true, return stale cache (for fallback)
 */
function readTokenCache(ignoreExpiry = false) {
  const path = getTokenCachePath();
  if (!existsSync(path)) return null;
  try {
    const cache = JSON.parse(readFileSync(path, 'utf8'));
    if (!cache.token || !cache.savedAt) return null;
    if (!ignoreExpiry && Date.now() - cache.savedAt > TOKEN_CACHE_TTL_MS) return null;
    return cache.token;
  } catch {
    return null;
  }
}

/**
 * Write token to disk cache.
 */
function writeTokenCache(token) {
  try {
    ensureCacheDir();
    writeFileSync(
      getTokenCachePath(),
      JSON.stringify({ token, savedAt: Date.now() }, null, 2),
      'utf8'
    );
  } catch {
    // non-fatal — cache write failure is fine
  }
}

/**
 * Scrape the fast.com API token from their app bundle.
 * Returns the token string, or throws on failure.
 */
async function scrapeToken(signal) {
  const html = await fetch('https://fast.com/', { cache: 'no-store', signal }).then(r => {
    if (!r.ok) throw new Error(`fast.com homepage returned ${r.status}`);
    return r.text();
  });

  const scriptMatch = html.match(/src="(\/app-[a-z0-9]+\.js)"/);
  if (!scriptMatch) throw new Error('could not locate app bundle in fast.com homepage');

  const bundle = await fetch(`https://fast.com${scriptMatch[1]}`, { signal }).then(r => {
    if (!r.ok) throw new Error(`fast.com bundle returned ${r.status}`);
    return r.text();
  });

  const tokenMatch = bundle.match(/token\s*:\s*"([a-zA-Z0-9]+)"/);
  if (!tokenMatch) throw new Error('could not extract API token from fast.com bundle');

  return tokenMatch[1];
}

/**
 * Resolve a fast.com API token with caching + graceful fallback:
 *   1. Fresh cache (< 24h) → use it
 *   2. Live scrape → use + save to cache
 *   3. Stale cache → use with warning
 *   4. All fail → return null (caller falls back to Cloudflare)
 */
async function resolveToken(signal) {
  // 1. Fresh cache
  const fresh = readTokenCache(false);
  if (fresh) return { token: fresh, source: 'cache' };

  // 2. Live scrape
  try {
    const token = await scrapeToken(signal);
    signal.throwIfAborted();
    writeTokenCache(token);
    return { token, source: 'live' };
  } catch (scrapeErr) {
    signal.throwIfAborted();
    // 3. Stale cache fallback
    const stale = readTokenCache(true);
    if (stale) {
      return { token: stale, source: 'stale', warning: `fast.com token refresh failed (${scrapeErr.message}); using cached token` };
    }
    // 4. Nothing
    return { token: null, source: 'none', warning: `fast.com token unavailable (${scrapeErr.message}); falling back to Cloudflare` };
  }
}

/**
 * Use fast.com API to get CDN test targets.
 * Picks the best target (lowest latency via a quick probe of all returned URLs).
 */
async function resolveFast(signal) {
  const { token, source, warning } = await resolveToken(signal);
  signal.throwIfAborted();

  // Full Cloudflare fallback if token is completely unavailable
  if (!token) {
    console.warn(`[netblip] ⚠️  ${warning}`);
    return {
      ...CLOUDFLARE,
      _uploadNote: 'fast.com unavailable; all measurements via Cloudflare',
      _providerFallback: true,
    };
  }

  if (warning) {
    console.warn(`[netblip] ⚠️  ${warning}`);
  }

  let targets;
  try {
    const data = await fetch(
      `https://api.fast.com/netflix/speedtest/v2?https=true&token=${token}&urlCount=5`,
      { cache: 'no-store', signal }
    ).then(r => {
      if (!r.ok) throw new Error(`fast.com API returned ${r.status}`);
      return r.json();
    });

    targets = data?.targets;
    if (!targets?.length) throw new Error('no test servers returned');
  } catch (apiErr) {
    signal.throwIfAborted();
    // API call failed — if we got here via stale token, try to re-scrape once
    if (source === 'stale') {
      console.warn(`[netblip] ⚠️  fast.com API failed with stale token; retrying with fresh scrape...`);
      try {
        const freshToken = await scrapeToken(signal);
        signal.throwIfAborted();
        writeTokenCache(freshToken);
        const data = await fetch(
          `https://api.fast.com/netflix/speedtest/v2?https=true&token=${freshToken}&urlCount=5`,
          { cache: 'no-store', signal }
        ).then(r => r.json());
        targets = data?.targets;
      } catch {
        signal.throwIfAborted();
        // give up
      }
    }

    if (!targets?.length) {
      console.warn(`[netblip] ⚠️  fast.com API failed (${apiErr.message}); falling back to Cloudflare`);
      return {
        ...CLOUDFLARE,
        _uploadNote: 'fast.com API unavailable; all measurements via Cloudflare',
        _providerFallback: true,
      };
    }
  }

  // Pick best target: probe all with a 1-byte range request, pick fastest
  let downloadUrl;
  try {
    downloadUrl = await pickBestTarget(targets, signal);
  } catch (err) {
    signal.throwIfAborted();
    console.warn(`[netblip] ⚠️  fast.com CDN probes failed (${err.message}); falling back to Cloudflare`);
    return {
      ...CLOUDFLARE,
      _uploadNote: 'fast.com CDN targets unavailable; all measurements via Cloudflare',
      _providerFallback: true,
    };
  }
  const latencyUrl = buildLatencyUrl(downloadUrl);

  return {
    provider: 'fast',
    latencyUrl,
    downloadUrl,
    uploadUrl: CLOUDFLARE.uploadUrl,
    _uploadNote: 'fast.com has no upload endpoint; upload measured via Cloudflare',
  };
}

/**
 * Probe all CDN targets with a 1-byte range request and return the URL of the fastest.
 * Falls back to the first target if all probes fail.
 */
async function pickBestTarget(targets, signal) {
  const results = await Promise.allSettled(
    targets.map(async (t) => {
      const start = performance.now();
      const res = await fetch(t.url, {
        headers: { Range: 'bytes=0-0' },
        cache: 'no-store',
        signal,
      });
      if (!res.ok) {
        throw new Error(`target probe failed: ${res.status}`);
      }
      // Validate that the CDN honored the one-byte range before reading.
      await consumeOneByteRange(res, signal);
      return { url: t.url, ms: performance.now() - start };
    })
  );

  signal.throwIfAborted();
  let best = null;
  for (const r of results) {
    if (r.status === 'fulfilled') {
      if (!best || r.value.ms < best.ms) best = r.value;
    }
  }

  if (!best) throw new Error('no CDN target passed the one-byte range probe');
  return best.url;
}

/**
 * Build a dedicated latency URL from a fast.com CDN download URL.
 * Uses a 1-byte range request to the same endpoint — much more accurate
 * than probing the root origin, as it exercises the actual CDN path.
 */
function buildLatencyUrl(downloadUrl) {
  // We'll ping this URL in latency.js using HEAD or a 1-byte range.
  // Append a marker so measureLatency can detect it needs Range: bytes=0-0
  // Instead, return a separate small-payload URL the standard latency prober can hit.
  // The cleanest approach: use the same CDN URL with a ?bytes=0-style param isn't
  // available on nflxvideo, but a Range: bytes=0-0 works — so we wrap it as a
  // special object that providers can supply.
  return downloadUrl; // latency.js will use Range: bytes=0-0 for nflxvideo hosts
}

/**
 * Resolve provider URLs by name.
 *
 * @param {string} [name='cloudflare'] - Provider name: 'cloudflare' | 'fast'
 * @returns {Promise<{ provider: string, latencyUrl: string, downloadUrl: string, uploadUrl: string, _uploadNote?: string }>}
 */
export async function resolveProvider(name = 'cloudflare', options = {}) {
  if (options.signal?.aborted) throw new NetworkAbortError('provider', options.signal.reason);
  switch (name.toLowerCase()) {
    case 'cloudflare':
      return { ...CLOUDFLARE };
    case 'fast':
      return withNetworkTimeout('provider', resolveFast, {
        signal: options.signal,
        timeoutMs: options.timeoutMs ?? 15_000,
      });
    default:
      throw new Error(`[netblip] Unknown provider "${name}". Available: cloudflare, fast`);
  }
}

export const PROVIDERS = ['cloudflare', 'fast'];
