import { describe, it, beforeEach, afterEach, after } from 'node:test';
import { expect, each, fn, clearMocks, restoreGlobals } from './fixtures/native-helpers.js';
import { speedtest } from '../src/index.js';
import { resolveConfig } from '../src/config.js';

function mockNetwork() {
  global.fetch = fn(async (url, options = {}) => {
    if (options.method === 'HEAD') {
      return { ok: true, status: 200 };
    }
    if (String(url).includes('__down?bytes=25000000')) {
      let sent = false;
      return {
        ok: true,
        status: 200,
        body: {
          getReader: () => ({
            read: async () => {
              if (sent) return { done: true };
              sent = true;
              return { done: false, value: new Uint8Array(100) };
            },
          }),
        },
      };
    }
    if (options.method === 'POST') {
      return { ok: true, status: 200 };
    }
    throw new Error(`Unexpected request: ${url}`);
  });
}

describe('selective measurement stages', () => {
  beforeEach(() => mockNetwork());

  each([
    ['latency', 'HEAD', 'latency'],
    ['download', undefined, 'download'],
    ['upload', 'POST', 'upload'],
  ])('runs only the %s probe', async (stage, method, expectedField) => {
    const events = [];
    const result = await speedtest({
      stages: [stage],
      latencySamples: 1,
      uploadSizeMB: 0.0001,
      onProgress: ({ stage: name }) => events.push(name),
    });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch.mock.calls[0][1].method).toBe(method);
    expect(events).toEqual([stage]);
    expect(Object.keys(result)).toEqual([expectedField, 'unit', 'provider']);
    expect(result.provider).toBe('cloudflare');
  });

  it('runs selected stages in the requested order', async () => {
    const events = [];
    const result = await speedtest({
      stages: ['upload', 'latency'],
      latencySamples: 1,
      uploadSizeMB: 0.0001,
      onProgress: ({ stage }) => events.push(stage),
    });

    expect(events).toEqual(['upload', 'latency']);
    expect(global.fetch.mock.calls.map(([, options]) => options.method))
      .toEqual(['POST', 'HEAD']);
    expect(Object.keys(result)).toEqual(['upload', 'latency', 'unit', 'provider']);
    expect(result).not.toHaveProperty('download');
  });

  it('preserves all measurements when stages are omitted', async () => {
    const events = [];
    const result = await speedtest({
      latencySamples: 1,
      uploadSizeMB: 0.0001,
      onProgress: ({ stage }) => events.push(stage),
    });

    expect(events).toEqual(['latency', 'download', 'upload']);
    expect(global.fetch).toHaveBeenCalledTimes(3);
    expect(result).toHaveProperty('latency.avg');
    expect(result).toHaveProperty('download');
    expect(result).toHaveProperty('upload');
  });

  each([
    null,
    [],
    'download',
    ['not-a-stage'],
    ['latency', 'latency'],
    [1],
    ['download', 'upload', 'unknown'],
  ])('rejects invalid stage selection %s', (stages) => {
    expect(() => resolveConfig({ stages })).toThrow('stages');
  });

  it('rejects saving partial results before performing any network request', async () => {
    await expect(speedtest({
      stages: ['download'],
      saveHistory: true,
    })).rejects.toThrow('Saving history requires all');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

afterEach(restoreGlobals);
