import { setTimeout as scheduleTimeout, clearTimeout as cancelTimeout } from 'node:timers';

export class NetworkTimeoutError extends Error {
  constructor(stage, timeoutMs) {
    super(`${stage} timed out after ${timeoutMs} ms`);
    this.name = 'NetworkTimeoutError';
    this.code = 'NETBLIP_TIMEOUT';
    this.stage = stage;
    this.timeoutMs = timeoutMs;
  }
}

export class NetworkAbortError extends Error {
  constructor(stage, cause) {
    super(`${stage} was aborted`, { cause });
    this.name = 'NetworkAbortError';
    this.code = 'NETBLIP_ABORTED';
    this.stage = stage;
  }
}

/**
 * Bound the entire async operation, including streaming response bodies.
 * Abort the underlying fetch via the supplied signal, and race against abort
 * so even an uncooperative transport cannot hold the caller indefinitely.
 */
export async function withNetworkTimeout(stage, operation, { timeoutMs = 15_000, signal } = {}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    throw new RangeError(`${stage} timeoutMs must be a positive integer <= 2147483647`);
  }
  if (signal?.aborted) throw new NetworkAbortError(stage, signal.reason);

  const controller = new AbortController();
  let rejectAborted;
  const aborted = new Promise((_, reject) => {
    rejectAborted = reject;
  });
  function handleAbort() {
    const reason = controller.signal.reason;
    rejectAborted(
      reason instanceof NetworkTimeoutError ? reason : new NetworkAbortError(stage, reason)
    );
  }
  function forwardAbort() {
    controller.abort(signal.reason);
  }

  controller.signal.addEventListener('abort', handleAbort, { once: true });
  signal?.addEventListener('abort', forwardAbort, { once: true });
  const timer = scheduleTimeout(() => {
    controller.abort(new NetworkTimeoutError(stage, timeoutMs));
  }, timeoutMs);

  try {
    return await Promise.race([
      Promise.resolve().then(() => {
        controller.signal.throwIfAborted();
        return operation(controller.signal);
      }),
      aborted,
    ]);
  } finally {
    cancelTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
    controller.signal.removeEventListener('abort', handleAbort);
  }
}
