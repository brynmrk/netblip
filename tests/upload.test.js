import { jest } from '@jest/globals';
import { measureUpload } from '../src/upload.js';

const mockFetch = jest.fn();
global.fetch = mockFetch;
global.performance = { now: jest.fn() };
global.crypto = { getRandomValues: jest.fn() };

describe('measureUpload', () => {
  beforeEach(() => jest.clearAllMocks());

  it('calculates Mbps from payload size and elapsed time', async () => {
    // sizeMB=10 → 10 * 1000 * 1000 bytes (decimal) → 10,000,000 bytes
    // 10,000,000 * 8 / 4s / 1,000,000 = 20 Mbps
    performance.now
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(4000);

    mockFetch.mockResolvedValue({ ok: true, status: 200 });

    // Pass sizeMB as a decimal-byte count via a custom calculation:
    // Our upload.js uses sizeMB * 1024 * 1024 (binary MiB), so to get exactly 20:
    // bytes = 10_000_000 → sizeMB = 10_000_000 / (1024*1024) ≈ 9.5367...
    // Instead, let's just use toBeCloseTo for a real-world tolerance
    const result = await measureUpload('https://example.com/upload', 10);
    // 10 * 1024 * 1024 bytes * 8 / 4s / 1_000_000 ≈ 20.97 Mbps
    expect(result).toBeCloseTo(20.97, 1);
  });

  it('accepts 413 (payload too large) as a valid response', async () => {
    performance.now.mockReturnValueOnce(0).mockReturnValueOnce(1000);
    mockFetch.mockResolvedValue({ ok: false, status: 413 });

    // Should not throw
    await expect(measureUpload('https://example.com/upload', 1)).resolves.toBeGreaterThan(0);
  });

  it('throws on unexpected non-ok response', async () => {
    performance.now.mockReturnValue(0);
    mockFetch.mockResolvedValue({ ok: false, status: 500 });

    await expect(measureUpload('https://example.com/upload', 1)).rejects.toThrow('500');
  });
});
