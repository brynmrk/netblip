/**
 * Measures download speed by fetching a large payload.
 * Returns speed in Mbps.
 */
export async function measureDownload(url) {
  const start = performance.now();
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Download probe failed: ${res.status}`);

  // Stream the body and count bytes
  const reader = res.body.getReader();
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
  }

  const elapsed = (performance.now() - start) / 1000; // seconds
  const mbps = (bytes * 8) / (elapsed * 1_000_000);
  return Math.round(mbps * 100) / 100;
}
