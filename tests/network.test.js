import { describe, it, beforeEach, afterEach } from 'node:test';
import { expect, each, fn, spyOn, clearMocks, restoreMocks, restoreGlobals } from './fixtures/native-helpers.js';
import { withNetworkTimeout } from '../src/network.js';
import { measureDownload } from '../src/download.js';
import { measureUpload } from '../src/upload.js';
import { measureLatency } from '../src/latency.js';
import { speedtest } from '../src/index.js';

describe('network deadlines and cancellation', () => {
  afterEach(() => {
    restoreMocks();
  });

  it('times out an uncooperative operation with a stage-specific error', async () => {
    let operationSignal;
    const request = withNetworkTimeout('download', (signal) => {
      operationSignal = signal;
      return new Promise(() => {});
    }, { timeoutMs: 15 });

    await expect(request).rejects.toMatchObject({
      code: 'NETBLIP_TIMEOUT',
      stage: 'download',
      timeoutMs: 15,
    });
    expect(operationSignal.aborted).toBe(true);
  });

  it('propagates caller cancellation and never starts an already-aborted operation', async () => {
    const controller = new AbortController();
    let networkSignal;
    const request = withNetworkTimeout('upload', (signal) => {
      networkSignal = signal;
      return new Promise(() => {});
    }, { signal: controller.signal, timeoutMs: 1000 });

    controller.abort(new Error('stop'));
    await expect(request).rejects.toMatchObject({
      code: 'NETBLIP_ABORTED',
      stage: 'upload',
    });

    const operation = fn();
    await expect(withNetworkTimeout('upload', operation, {
      signal: controller.signal,
    })).rejects.toMatchObject({ code: 'NETBLIP_ABORTED' });
    expect(operation).not.toHaveBeenCalled();
    // Cancellation may happen before the operation microtask starts.
    expect(networkSignal?.aborted ?? true).toBe(true);
  });

  it('rejects invalid timeout options', async () => {
    await expect(withNetworkTimeout('download', () => Promise.resolve(), {
      timeoutMs: 0,
    })).rejects.toThrow('timeoutMs');
  });

  it('times out a download stalled before response headers', async () => {
    let fetchSignal;
    global.fetch = fn((_url, options) => {
      fetchSignal = options.signal;
      return new Promise(() => {});
    });

    await expect(measureDownload('https://example.com', { timeoutMs: 15 }))
      .rejects.toMatchObject({ code: 'NETBLIP_TIMEOUT', stage: 'download' });
    expect(fetchSignal.aborted).toBe(true);
  });

  it('cancels a stalled streaming reader on download timeout', async () => {
    const reader = {
      read: fn(() => new Promise(() => {})),
      cancel: fn(() => Promise.resolve()),
      releaseLock: fn(),
    };
    global.fetch = fn(async () => ({
      ok: true,
      body: { getReader: () => reader },
    }));

    await expect(measureDownload('https://example.com', { timeoutMs: 15 }))
      .rejects.toMatchObject({ code: 'NETBLIP_TIMEOUT', stage: 'download' });
    expect(reader.read).toHaveBeenCalled();
    expect(reader.cancel).toHaveBeenCalledTimes(1);
  });

  it('times out a stalled upload before receiving acknowledgement', async () => {
    const previousCrypto = global.crypto;
    global.crypto = { getRandomValues: fn() };
    let fetchSignal;
    global.fetch = fn((_url, options) => {
      fetchSignal = options.signal;
      return new Promise(() => {});
    });
    try {
      await expect(measureUpload('https://example.com', 0.0001, { timeoutMs: 15 }))
        .rejects.toMatchObject({ code: 'NETBLIP_TIMEOUT', stage: 'upload' });
      expect(fetchSignal.aborted).toBe(true);
    } finally {
      global.crypto = previousCrypto;
    }
  });

  it('does not convert a timed-out CDN response body to a failed latency sample', async () => {
    let fetchSignal;
    global.fetch = fn(async (_url, options) => {
      fetchSignal = options.signal;
      return { ok: true, status: 206, arrayBuffer: () => new Promise(() => {}) };
    });

    await expect(measureLatency('https://cdn.nflxvideo.net/file', 1, { timeoutMs: 15 }))
      .rejects.toMatchObject({ code: 'NETBLIP_TIMEOUT', stage: 'latency' });
    expect(fetchSignal.aborted).toBe(true);
  });

  it('stops the complete speed test before another stage when caller aborts', async () => {
    const controller = new AbortController();
    global.fetch = fn(async () => ({ ok: true }));

    await expect(speedtest({
      latencySamples: 1,
      signal: controller.signal,
      onProgress: ({ stage }) => {
        if (stage === 'download') controller.abort();
      },
    })).rejects.toMatchObject({ code: 'NETBLIP_ABORTED', stage: 'download' });

    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});

afterEach(restoreGlobals);
