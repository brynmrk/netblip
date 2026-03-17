/**
 * Measures latency (ping) to a given URL.
 * Performs multiple HEAD requests and returns avg, min, max, jitter (ms).
 */
export async function measureLatency(url, samples = 5) {
  const times = [];

  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    try {
      await fetch(url, { method: 'HEAD', cache: 'no-store' });
    } catch {
      // ignore individual failures
    }
    times.push(performance.now() - start);
  }

  if (times.length === 0) throw new Error('All latency probes failed');

  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  const min = Math.min(...times);
  const max = Math.max(...times);
  // Jitter = mean absolute deviation from avg
  const jitter = times.reduce((a, b) => a + Math.abs(b - avg), 0) / times.length;

  return {
    avg: Math.round(avg),
    min: Math.round(min),
    max: Math.round(max),
    jitter: Math.round(jitter),
  };
}
