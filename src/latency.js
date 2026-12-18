/**
 * Measures latency (ping) to a given URL.
 * Performs multiple requests and returns avg, min, max, jitter (ms).
 *
 * Strategy per host:
 *   - nflxvideo.net (fast.com CDN): GET with Range: bytes=0-0
 *     Probes the actual CDN endpoint with a 1-byte fetch — far more accurate
 *     than a HEAD to the CDN root, which often gets served by a different edge.
 *   - All others: HEAD request (no body transfer)
 */

import { withNetworkTimeout } from './network.js';

import { consumeOneByteRange } from './range.js';

const RANGE_PROBE_HOSTS = ['nflxvideo.net'];

function needsRangeProbe(url) {
  try {
    const host = new URL(url).hostname;
    return RANGE_PROBE_HOSTS.some(h => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

async function probe(url, useRange, signal) {
  if (useRange) {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-0' },
      cache: 'no-store',
      signal,
    });
    if (!res.ok) throw new Error(`Latency probe failed: ${res.status}`);
    await consumeOneByteRange(res, signal);
  } else {
    const res = await fetch(url, { method: 'HEAD', cache: 'no-store', signal });
    if (!res.ok) throw new Error(`Latency probe failed: ${res.status}`);
  }
}

/**
 * Measure latency to a URL.
 *
 * @param {string} url
 * @param {number} [samples=5]
 * @returns {Promise<{ avg: number, min: number, max: number, jitter: number }>}
 */
export async function measureLatency(url, samples = 5, options = {}) {
  return withNetworkTimeout('latency', async (signal) => {
    const useRange = needsRangeProbe(url);
    const times = [];

    for (let i = 0; i < samples; i++) {
      const start = performance.now();
      try {
        await probe(url, useRange, signal);
        signal.throwIfAborted();
        times.push(performance.now() - start);
      } catch (err) {
        // Do not convert cancellation into an ordinary failed probe.
        if (signal.aborted) throw err;
      }
    }

    if (times.length === 0) throw new Error('All latency probes failed');

    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    const min = Math.min(...times);
    const max = Math.max(...times);
    const jitter = times.reduce((a, b) => a + Math.abs(b - avg), 0) / times.length;

    return {
      avg: Math.round(avg),
      min: Math.round(min),
      max: Math.round(max),
      jitter: Math.round(jitter),
    };
  }, { timeoutMs: options.timeoutMs ?? 15_000, signal: options.signal });
}
