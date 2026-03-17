/**
 * Measures upload speed by POSTing a large payload.
 * Returns speed in Mbps.
 */
export async function measureUpload(url, sizeMB = 10) {
  const bytes = sizeMB * 1024 * 1024;
  const payload = new Uint8Array(bytes);

  // Fill with random-ish data so it doesn't compress to nothing
  crypto.getRandomValues(payload.subarray(0, Math.min(bytes, 65536)));

  const start = performance.now();
  const res = await fetch(url, {
    method: 'POST',
    body: payload,
    headers: { 'Content-Type': 'application/octet-stream' },
    cache: 'no-store',
  });

  if (!res.ok && res.status !== 413) {
    throw new Error(`Upload probe failed: ${res.status}`);
  }

  const elapsed = (performance.now() - start) / 1000;
  const mbps = (bytes * 8) / (elapsed * 1_000_000);
  return Math.round(mbps * 100) / 100;
}
