import { describe, it, beforeEach, afterEach } from 'node:test';
import { expect, each, fn, spyOn, clearMocks, restoreMocks, restoreGlobals } from './fixtures/native-helpers.js';
import { writeFileSync, unlinkSync, existsSync, mkdirSync, rmdirSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { loadHistory, saveResult, computeTrends, getHistoryPath } from '../src/history.js';

const tmp = join(tmpdir(), `netblip-test-${Date.now()}.json`);

afterEach(() => {
  if (existsSync(tmp)) unlinkSync(tmp);
  delete process.env.NETBLIP_HISTORY_FILE;
});

const makeResult = (download, upload, latencyAvg) => ({
  download,
  upload,
  latency: { avg: latencyAvg, min: latencyAvg - 2, max: latencyAvg + 2, jitter: 1 },
  unit: 'Mbps',
});

describe('getHistoryPath', () => {
  it('returns explicit path when provided', () => {
    expect(getHistoryPath('/custom/path.json')).toBe('/custom/path.json');
  });

  it('uses NETBLIP_HISTORY_FILE env var when no path given', () => {
    process.env.NETBLIP_HISTORY_FILE = '/env/path.json';
    expect(getHistoryPath(null)).toBe('/env/path.json');
  });
});

describe('loadHistory', () => {
  it('returns [] when file does not exist', () => {
    expect(loadHistory('/nonexistent/path.json')).toEqual([]);
  });

  it('returns [] on corrupt JSON', () => {
    writeFileSync(tmp, 'not json');
    expect(loadHistory(tmp)).toEqual([]);
  });

  it('returns parsed array from valid file', () => {
    const data = [makeResult(100, 50, 10)];
    writeFileSync(tmp, JSON.stringify(data));
    expect(loadHistory(tmp)).toEqual(data);
  });
});

describe('saveResult', () => {
  it('creates file and saves result with timestamp', () => {
    const result = makeResult(90, 45, 12);
    saveResult(result, tmp);

    const saved = loadHistory(tmp);
    expect(saved).toHaveLength(1);
    expect(saved[0].download).toBe(90);
    expect(saved[0].timestamp).toBeDefined();
    expect(new Date(saved[0].timestamp).getFullYear()).toBeGreaterThan(2020);
  });

  it('appends to existing history', () => {
    saveResult(makeResult(90, 45, 12), tmp);
    saveResult(makeResult(80, 40, 15), tmp);

    const saved = loadHistory(tmp);
    expect(saved).toHaveLength(2);
    expect(saved[1].download).toBe(80);
  });
});

describe('computeTrends', () => {
  it('returns null for empty array', () => {
    expect(computeTrends([])).toBeNull();
  });

  it('returns null for null input', () => {
    expect(computeTrends(null)).toBeNull();
  });

  it('computes averages correctly', () => {
    const entries = [
      { ...makeResult(100, 50, 10), timestamp: '2024-01-01T00:00:00Z' },
      { ...makeResult(80, 40, 20), timestamp: '2024-01-02T00:00:00Z' },
    ];
    const trends = computeTrends(entries);
    expect(trends.download.avg).toBe(90);
    expect(trends.upload.avg).toBe(45);
    expect(trends.latency.avg).toBe(15);
    expect(trends.count).toBe(2);
  });

  it('detects improving download trend', () => {
    const entries = [
      { ...makeResult(50, 20, 20), timestamp: '2024-01-01T00:00:00Z' },
      { ...makeResult(50, 20, 20), timestamp: '2024-01-02T00:00:00Z' },
      { ...makeResult(100, 20, 20), timestamp: '2024-01-03T00:00:00Z' },
      { ...makeResult(100, 20, 20), timestamp: '2024-01-04T00:00:00Z' },
    ];
    const trends = computeTrends(entries);
    expect(trends.download.trend).toBe('improving');
  });

  it('detects declining latency trend (latency rising = worse)', () => {
    // latency goes up → network is getting worse → trend = 'declining'
    const entries = [
      { ...makeResult(100, 50, 10), timestamp: '2024-01-01T00:00:00Z' },
      { ...makeResult(100, 50, 10), timestamp: '2024-01-02T00:00:00Z' },
      { ...makeResult(100, 50, 50), timestamp: '2024-01-03T00:00:00Z' },
      { ...makeResult(100, 50, 50), timestamp: '2024-01-04T00:00:00Z' },
    ];
    const trends = computeTrends(entries);
    expect(trends.latency.trend).toBe('declining');
  });

  it('returns stable when variance is small', () => {
    const entries = [
      { ...makeResult(100, 50, 10), timestamp: '2024-01-01T00:00:00Z' },
      { ...makeResult(102, 51, 10), timestamp: '2024-01-02T00:00:00Z' },
    ];
    const trends = computeTrends(entries);
    expect(trends.download.trend).toBe('stable');
  });
});
