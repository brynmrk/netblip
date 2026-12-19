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

import { latencyProbeMethod, legacyLatencyProbe, legacyLatencySummary } from './latency-probe.js';

/**
 * Measure latency to a URL.
 *
 * @param {string} url
 * @param {number} [samples=5]
 * @returns {Promise<{ avg: number, min: number, max: number, jitter: number }>}
 */
export async function measureLatency(url, samples = 5, options = {}) {
  return withNetworkTimeout('latency', async (signal) => {
    const method = latencyProbeMethod(url);
    const times = [];

    for (let i = 0; i < samples; i++) {
      const start = performance.now();
      try {
        await legacyLatencyProbe(url, method, signal);
        signal.throwIfAborted();
        times.push(performance.now() - start);
      } catch (err) {
        // Do not convert cancellation into an ordinary failed probe.
        if (signal.aborted) throw err;
      }
    }

    return legacyLatencySummary(times);
  }, { timeoutMs: options.timeoutMs ?? 15_000, signal: options.signal });
}
