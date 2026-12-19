import { describe, it, beforeEach, afterEach, after } from 'node:test';
import { expect, each, fn, spyOn, clearMocks, restoreMocks, restoreGlobals } from './fixtures/native-helpers.js';
import { measureLatency } from '../src/latency.js';

// Mock fetch globally
const mockFetch = fn();
global.fetch = mockFetch;
global.performance = { now: fn() };

describe('measureLatency', () => {
  beforeEach(() => {
    clearMocks();
  });

  it('returns avg/min/max/jitter rounded to integers', async () => {
    // Simulate 3 round-trip times: 10ms, 20ms, 30ms
    let call = 0;
    const times = [0, 10, 10, 30, 30, 60]; // pairs: start, end
    performance.now.mockImplementation(() => times[call++]);

    mockFetch.mockResolvedValue({ ok: true });

    const result = await measureLatency('https://example.com', 3);

    expect(result).toEqual({
      avg: 20,
      min: 10,
      max: 30,
      jitter: expect.any(Number),
    });
  });

  it('excludes failed probes from latency statistics', async () => {
    // Failure uses one clock read; successes use two each.
    let call = 0;
    const times = [0, 10, 30, 40, 70];
    performance.now.mockImplementation(() => times[call++]);

    mockFetch
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: true });

    const result = await measureLatency('https://example.com', 3);
    expect(result).toEqual({ avg: 25, min: 20, max: 30, jitter: 5 });
  });

  it('excludes non-2xx HTTP responses from latency statistics', async () => {
    let call = 0;
    const times = [0, 10, 25];
    performance.now.mockImplementation(() => times[call++]);

    mockFetch
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, status: 200 });

    const result = await measureLatency('https://example.com', 2);
    expect(result).toEqual({ avg: 15, min: 15, max: 15, jitter: 0 });
  });

  it('rejects when every latency probe fails', async () => {
    performance.now.mockReturnValue(0);
    mockFetch.mockRejectedValue(new Error('network down'));

    await expect(measureLatency('https://example.com', 3))
      .rejects.toThrow('All latency probes failed');
  });

  it('does not treat a deceptive hostname suffix as Netflix CDN', async () => {
    performance.now.mockReturnValueOnce(0).mockReturnValueOnce(10);
    mockFetch.mockResolvedValue({ ok: true, status: 200 });

    await expect(measureLatency('https://notnflxvideo.net/file', 1))
      .resolves.toMatchObject({ avg: 10 });
    expect(mockFetch.mock.calls[0][1].method).toBe('HEAD');
  });

  it('rejects CDN servers that ignore byte range requests', async () => {
    performance.now.mockReturnValue(0);
    const drain = fn();
    mockFetch.mockResolvedValue({ ok: true, status: 200, arrayBuffer: drain });

    await expect(measureLatency('https://cdn.nflxvideo.net/file', 1))
      .rejects.toThrow('All latency probes failed');
    expect(drain).not.toHaveBeenCalled();
  });

  it('rejects an invalid Content-Range and avoids response buffering', async () => {
    performance.now.mockReturnValue(0);
    const drain = fn();
    mockFetch.mockResolvedValue({
      ok: true,
      status: 206,
      headers: { get: (name) => name === 'content-range' ? 'bytes 5-5/100' : null },
      arrayBuffer: drain,
    });
    await expect(measureLatency('https://cdn.nflxvideo.net/file', 1))
      .rejects.toThrow('All latency probes failed');
    expect(drain).not.toHaveBeenCalled();
  });

  it('rejects non-2xx CDN range probes', async () => {
    performance.now.mockReturnValue(0);
    mockFetch.mockResolvedValue({ ok: false, status: 500 });

    await expect(measureLatency('https://test.nflxvideo.net/file', 1))
      .rejects.toThrow('All latency probes failed');
  });
});

after(restoreGlobals);
