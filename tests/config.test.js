import { describe, it, beforeEach, afterEach } from 'node:test';
import { expect, each, fn, spyOn, clearMocks, restoreMocks, restoreGlobals } from './fixtures/native-helpers.js';
import { resolveConfig, BUILTIN_DEFAULTS } from '../src/config.js';
import { writeFileSync, unlinkSync, existsSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

describe('resolveConfig', () => {
  const tmpConfig = join(tmpdir(), 'netblip-test.json');

  afterEach(() => {
    // Clean env
    delete process.env.NETBLIP_CONFIG;
    delete process.env.NETBLIP_LATENCY_URL;
    delete process.env.NETBLIP_DOWNLOAD_URL;
    delete process.env.NETBLIP_UPLOAD_URL;
    delete process.env.NETBLIP_LATENCY_SAMPLES;
    delete process.env.NETBLIP_UPLOAD_SIZE_MB;
    delete process.env.NETBLIP_PROVIDER_TIMEOUT_MS;
    delete process.env.NETBLIP_LATENCY_TIMEOUT_MS;
    delete process.env.NETBLIP_DOWNLOAD_TIMEOUT_MS;
    delete process.env.NETBLIP_UPLOAD_TIMEOUT_MS;
    if (existsSync(tmpConfig)) unlinkSync(tmpConfig);
  });

  it('returns built-in defaults when nothing else is set', () => {
    const config = resolveConfig();
    expect(config).toMatchObject(BUILTIN_DEFAULTS);
  });

  it('loads stage timeout overrides from environment', () => {
    process.env.NETBLIP_PROVIDER_TIMEOUT_MS = '1000';
    process.env.NETBLIP_LATENCY_TIMEOUT_MS = '2000';
    process.env.NETBLIP_DOWNLOAD_TIMEOUT_MS = '3000';
    process.env.NETBLIP_UPLOAD_TIMEOUT_MS = '4000';

    expect(resolveConfig()).toMatchObject({
      providerTimeoutMs: 1000,
      latencyTimeoutMs: 2000,
      downloadTimeoutMs: 3000,
      uploadTimeoutMs: 4000,
    });
  });

  each([
    ['latencySamples', 0],
    ['latencySamples', 101],
    ['latencySamples', 1.5],
    ['latencySamples', NaN],
    ['uploadSizeMB', 0],
    ['uploadSizeMB', -1],
    ['uploadSizeMB', Infinity],
    ['uploadSizeMB', 101],
    ['downloadTimeoutMs', 0],
    ['latencyTimeoutMs', 300_001],
    ['providerTimeoutMs', 1.5],
    ['uploadTimeoutMs', NaN],
  ])('rejects invalid numeric option %s=%s', (name, value) => {
    expect(() => resolveConfig({ [name]: value })).toThrow(name);
  });

  each([
    ['provider', 'unsupported'],
    ['provider', 42],
    ['downloadUrl', 'file:///tmp/data'],
    ['latencyUrl', 'not a url'],
    ['uploadUrl', 'ftp://example.com'],
    ['saveHistory', 'true'],
    ['historyFile', ''],
    ['onProgress', 'not a callback'],
  ])('rejects invalid option %s', (name, value) => {
    expect(() => resolveConfig({ [name]: value })).toThrow(name);
  });

  it('accepts valid boundary values and HTTP endpoint overrides', () => {
    expect(resolveConfig({
      latencySamples: 100,
      uploadSizeMB: 100,
      latencyTimeoutMs: 300_000,
      provider: 'FAST',
      downloadUrl: 'http://localhost:8080/download',
    })).toMatchObject({
      latencySamples: 100, uploadSizeMB: 100, provider: 'FAST',
    });
  });

  it('rejects invalid environment overrides', () => {
    process.env.NETBLIP_UPLOAD_SIZE_MB = 'not-a-number';
    expect(() => resolveConfig()).toThrow('uploadSizeMB');
  });

  it('runtime opts override defaults', () => {
    const config = resolveConfig({ latencySamples: 10 });
    expect(config.latencySamples).toBe(10);
    expect(config.uploadSizeMB).toBe(BUILTIN_DEFAULTS.uploadSizeMB);
  });

  it('env vars override defaults', () => {
    process.env.NETBLIP_LATENCY_URL = 'https://custom-latency.example.com';
    process.env.NETBLIP_LATENCY_SAMPLES = '8';

    const config = resolveConfig();
    expect(config.latencyUrl).toBe('https://custom-latency.example.com');
    expect(config.latencySamples).toBe(8);
  });

  it('runtime opts override env vars', () => {
    process.env.NETBLIP_LATENCY_SAMPLES = '8';
    const config = resolveConfig({ latencySamples: 3 });
    expect(config.latencySamples).toBe(3);
  });

  it('loads config from NETBLIP_CONFIG file path', () => {
    writeFileSync(tmpConfig, JSON.stringify({ uploadSizeMB: 50, latencySamples: 3 }));
    process.env.NETBLIP_CONFIG = tmpConfig;

    const config = resolveConfig();
    expect(config.uploadSizeMB).toBe(50);
    expect(config.latencySamples).toBe(3);
  });

  it('runtime opts override file config', () => {
    writeFileSync(tmpConfig, JSON.stringify({ uploadSizeMB: 50 }));
    process.env.NETBLIP_CONFIG = tmpConfig;

    const config = resolveConfig({ uploadSizeMB: 5 });
    expect(config.uploadSizeMB).toBe(5);
  });

  it('warns and falls back to defaults on invalid JSON', () => {
    writeFileSync(tmpConfig, 'not-valid-json');
    process.env.NETBLIP_CONFIG = tmpConfig;

    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    const config = resolveConfig();
    expect(config).toMatchObject(BUILTIN_DEFAULTS);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('could not parse'));
    warnSpy.mockRestore();
  });
});
