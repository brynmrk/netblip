import { randomFillSync } from 'node:crypto';
import { withNetworkTimeout } from './network.js';

/**
 * Measures upload speed by POSTing a large payload.
 * Returns speed in Mbps.
 */
export async function measureUpload(url, sizeMB = 10, options = {}) {
  return withNetworkTimeout('upload', async (signal) => {
    const bytes = sizeMB * 1024 * 1024;
    const payload = new Uint8Array(bytes);

    // Fill with random-ish data so it doesn't compress to nothing
    randomFillSync(payload.subarray(0, Math.min(bytes, 65536)));

    const start = performance.now();
    const res = await fetch(url, {
      method: 'POST',
      body: payload,
      headers: { 'Content-Type': 'application/octet-stream' },
      cache: 'no-store',
      signal,
    });
    signal.throwIfAborted();

    if (!res.ok) {
      throw new Error(`Upload probe failed: ${res.status}`);
    }

    const elapsed = (performance.now() - start) / 1000;
    const mbps = (bytes * 8) / (elapsed * 1_000_000);
    return Math.round(mbps * 100) / 100;
  }, { timeoutMs: options.timeoutMs ?? 60_000, signal: options.signal });
}
