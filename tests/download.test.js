import { describe, it, beforeEach, afterEach, after } from 'node:test';
import { expect, each, fn, spyOn, clearMocks, restoreMocks, restoreGlobals } from './fixtures/native-helpers.js';
import { measureDownload } from '../src/download.js';

const mockFetch = fn();
global.fetch = mockFetch;
global.performance = { now: fn() };

describe('measureDownload', () => {
  beforeEach(() => clearMocks());

  it('calculates Mbps from bytes and elapsed time', async () => {
    // Use exact decimal bytes so the math is clean:
    // 25,000,000 bytes * 8 / 2s / 1,000,000 = 100 Mbps
    const chunkSize = 25_000_000;
    performance.now
      .mockReturnValueOnce(0)       // start
      .mockReturnValueOnce(2000);   // end (2000ms = 2s)

    const mockReader = {
      read: fn()
        .mockResolvedValueOnce({ done: false, value: new Uint8Array(chunkSize) })
        .mockResolvedValueOnce({ done: true }),
    };

    mockFetch.mockResolvedValue({
      ok: true,
      body: { getReader: () => mockReader },
    });

    const result = await measureDownload('https://example.com/download');
    expect(result).toBe(100);
  });

  it('throws on non-ok response', async () => {
    performance.now.mockReturnValue(0);
    mockFetch.mockResolvedValue({ ok: false, status: 503 });

    await expect(measureDownload('https://example.com')).rejects.toThrow('503');
  });
});

after(restoreGlobals);
