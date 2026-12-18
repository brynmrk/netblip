import { withNetworkTimeout } from './network.js';

/**
 * Measures download speed by fetching a large payload.
 * Returns speed in Mbps.
 */
export async function measureDownload(url, options = {}) {
  return withNetworkTimeout('download', async (signal) => {
    const start = performance.now();
    const res = await fetch(url, { cache: 'no-store', signal });
    signal.throwIfAborted();
    if (!res.ok) throw new Error(`Download probe failed: ${res.status}`);
    if (!res.body) throw new Error('Download probe returned no response body');

    const reader = res.body.getReader();
    let completed = false;
    function cancelReader() {
      try {
        // A pending read must be cancelled when a request times out or is aborted.
        Promise.resolve(reader.cancel?.()).catch(() => {});
      } catch {
        // Cancellation is best-effort; keep the original failure.
      }
    }
    signal.addEventListener('abort', cancelReader, { once: true });

    try {
      let bytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        signal.throwIfAborted();
        if (done) break;
        bytes += value.byteLength;
      }

      completed = true;
      const elapsed = (performance.now() - start) / 1000;
      const mbps = (bytes * 8) / (elapsed * 1_000_000);
      return Math.round(mbps * 100) / 100;
    } finally {
      signal.removeEventListener('abort', cancelReader);
      if (!completed) cancelReader();
      reader.releaseLock?.();
    }
  }, { timeoutMs: options.timeoutMs ?? 60_000, signal: options.signal });
}
