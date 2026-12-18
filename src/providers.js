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
 *   Tokens rejected by the API are invalidated and refreshed once.
 *   If both attempts fail, Cloudflare is used as full fallback.
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'fs';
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
    if (typeof cache?.token !== 'string' || !/^[a-zA-Z0-9]+$/.test(cache.token) ||
      !Number.isFinite(cache.savedAt) || cache.savedAt <= 0 || cache.savedAt > Date.now()) {
      return null;
    }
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
 * A rejected token must not remain cached for the next invocation.
 * Only delete if the file still contains the token we saw rejected.
 */
function invalidateTokenCache(rejectedToken) {
  if (readTokenCache(true) !== rejectedToken) return;
  try {
    rmSync(getTokenCachePath(), { force: true });
  } catch {
    // Cache cleanup is best-effort; the current invocation still falls back.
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
    // Write to cache only after the Fast API accepts this token.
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
 * A revoked token is different from an ordinary network/API failure:
 * only explicit HTTP auth rejections trigger another token scrape.
 */
class FastTokenRejectedError extends Error {
  constructor(status) {
    super(`fast.com API rejected token (HTTP ${status})`);
    this.name = 'FastTokenRejectedError';
    this.status = status;
  }
}

/**
 * Query Fast.com for download targets. Invalid JSON and missing target lists
 * are errors, not successful discovery responses.
 */
async function requestFastTargets(token, signal) {
  const res = await fetch(
    `https://api.fast.com/netflix/speedtest/v2?https=true&token=${encodeURIComponent(token)}&urlCount=5`,
    { cache: 'no-store', signal }
  );
  signal.throwIfAborted();
  if (res.status === 401 || res.status === 403) {
    throw new FastTokenRejectedError(res.status);
  }
  if (!res.ok) throw new Error(`fast.com API returned ${res.status}`);

  const data = await res.json();
  signal.throwIfAborted();
  if (!Array.isArray(data?.targets) || data.targets.length === 0) {
    throw new Error('fast.com API returned no valid target list');
  }
  return data.targets;
}

function cloudflareFallback(note, error) {
  console.warn(`[netblip] ⚠️  ${error}; falling back to Cloudflare`);
  return {
    ...CLOUDFLARE,
    _uploadNote: note,
    _providerFallback: true,
  };
}

/**
 * Resolve a Fast.com CDN using at most two API attempts:
 * 1. Use a cached or scraped token.
 * 2. Only if explicitly rejected (401/403), invalidate it and scrape once.
 *    Retry the API one time. All other failures fall back immediately.
 * Never cache a newly scraped token until the API has accepted it.
 */
async function resolveFast(signal) {
  const { token, source, warning } = await resolveToken(signal);
  signal.throwIfAborted();
  if (!token) {
    return cloudflareFallback(
      'fast.com unavailable; all measurements via Cloudflare',
      warning
    );
  }

  if (warning) console.warn(`[netblip] ⚠️  ${warning}`);

  let targets;
  let acceptedToken = token;
  let shouldCache = source === 'live';
  try {
    try {
      targets = await requestFastTargets(token, signal);
    } catch (apiError) {
      signal.throwIfAborted();
      if (!(apiError instanceof FastTokenRejectedError)) throw apiError;

      // This token is known to be revoked, regardless of its cache age.
      invalidateTokenCache(token);
      console.warn('[netblip] ⚠️  fast.com token rejected; refreshing once...');
      const refreshedToken = await scrapeToken(signal);
      signal.throwIfAborted();
      acceptedToken = refreshedToken;
      shouldCache = true;
      targets = await requestFastTargets(refreshedToken, signal);
    }
    signal.throwIfAborted();
    if (shouldCache) writeTokenCache(acceptedToken);
  } catch (apiError) {
    signal.throwIfAborted();
    if (apiError instanceof FastTokenRejectedError) {
      invalidateTokenCache(acceptedToken);
    }
    return cloudflareFallback(
      'fast.com API unavailable; all measurements via Cloudflare',
      `fast.com API failed (${apiError.message})`
    );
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
 * Rejects invalid targets and falls back to Cloudflare if all probes fail.
 */
async function pickBestTarget(targets, signal) {
  const results = await Promise.allSettled(
    targets.map(async (t) => {
      if (typeof t?.url !== 'string') throw new Error('missing CDN target URL');
      const target = new URL(t.url);
      if (target.protocol !== 'https:' ||
        (target.hostname !== 'nflxvideo.net' && !target.hostname.endsWith('.nflxvideo.net'))) {
        throw new Error('invalid Fast.com CDN target URL');
      }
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
