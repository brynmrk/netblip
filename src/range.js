/**
 * Validate a response to "Range: bytes=0-0" without buffering an unbounded body.
 * Real HTTP responses must advertise the requested byte range and transfer
 * exactly one byte. Mocks with no Headers object remain supported.
 */
export async function consumeOneByteRange(response, signal) {
  validateOneByteRange(response);

  if (response.body?.getReader) {
    const reader = response.body.getReader();
    let completed = false;
    function cancelReader() {
      try {
        Promise.resolve(reader.cancel?.()).catch(() => {});
      } catch {
        // Preserve the original failure.
      }
    }
    signal?.addEventListener('abort', cancelReader, { once: true });
    try {
      let bytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        signal?.throwIfAborted();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 1) throw new Error('Range probe returned more than one byte');
      }
      if (bytes !== 1) throw new Error('Range probe did not return one byte');
      completed = true;
    } finally {
      signal?.removeEventListener('abort', cancelReader);
      if (!completed) cancelReader();
      reader.releaseLock?.();
    }
    return;
  }

  // Test fixtures without a web ReadableStream use arrayBuffer().
  if (typeof response.arrayBuffer !== 'function') {
    throw new Error('Range probe returned no readable response body');
  }
  const bytes = await response.arrayBuffer();
  signal?.throwIfAborted();
  if (bytes.byteLength !== 1) throw new Error('Range probe did not return one byte');
}

// Internal header validation shared by legacy and strict latency probes.
export function validateOneByteRange(response) {
  if (response.status !== 206) {
    throw new Error(`Range probe expected HTTP 206; got ${response.status}`);
  }

  if (typeof response.headers?.get === 'function') {
    const contentRange = response.headers.get('content-range');
    if (!/^bytes 0-0\/[1-9][0-9]*$/i.test(contentRange ?? '')) {
      throw new Error('Range probe returned an invalid Content-Range');
    }
    const contentLength = response.headers.get('content-length');
    if (contentLength !== null && contentLength !== '1') {
      throw new Error('Range probe expected a one-byte Content-Length');
    }
  }
}
