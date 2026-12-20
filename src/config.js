import { readFileSync, existsSync } from 'fs';
import { resolve, join } from 'path';
import { homedir } from 'os';

/**
 * Built-in defaults
 */
export const ADAPTIVE_DEFAULTS = Object.freeze({
  durationMs: 5000, warmupDurationMs: 0, maxDownloadBytes: 52428800,
  maxUploadBytes: 20971520, maxUploadProbeBytes: 8388608,
});
export const ADAPTIVE_ENV = {
  durationMs: 'DURATION_MS', warmupDurationMs: 'WARMUP_DURATION_MS',
  maxDownloadBytes: 'MAX_DOWNLOAD_BYTES', maxUploadBytes: 'MAX_UPLOAD_BYTES',
  maxUploadProbeBytes: 'MAX_UPLOAD_PROBE_BYTES',
};
export const QUALITY_DEFAULTS = Object.freeze({
  enabled: false, sampleIntervalMs: 250, probeTimeoutMs: 1000, maxProbesPerStage: 32,
});
const QUALITY_ENV = {
  sampleIntervalMs: 'INTERVAL_MS', probeTimeoutMs: 'PROBE_TIMEOUT_MS', maxProbesPerStage: 'MAX_PROBES',
};
export function parseQualityInteger(value) {
  return typeof value === 'string' && /^[0-9]+$/.test(value) && value.trim() === value ? Number(value) : NaN;
}

export const BUILTIN_DEFAULTS = {
  measurementMode: 'fixed',
  adaptive: ADAPTIVE_DEFAULTS,
  connectionQuality: QUALITY_DEFAULTS,
  provider:       'cloudflare', // 'cloudflare' | 'fast'
  latencyUrl:     null,         // null = resolved from provider
  downloadUrl:    null,
  uploadUrl:      null,
  latencySamples: 5,
  uploadSizeMB:   10,
  stages: ['latency', 'download', 'upload'],
  providerTimeoutMs: 15_000,
  latencyTimeoutMs:  15_000,
  downloadTimeoutMs: 60_000,
  uploadTimeoutMs:   60_000,
  saveHistory:    false,   // opt-in: set to true or pass --save flag
  historyFile:    null,    // null = use default ~/.netblip/history.json
};

/**
 * Candidate config file locations (checked in order, first found wins):
 *  1. NETBLIP_CONFIG env var
 *  2. ./netblip.config.json  (project-local)
 *  3. ~/.netbliprc           (user home)
 */
function findConfigFile() {
  if (process.env.NETBLIP_CONFIG) {
    return resolve(process.env.NETBLIP_CONFIG);
  }
  const local = resolve(process.cwd(), 'netblip.config.json');
  if (existsSync(local)) return local;

  const home = join(homedir(), '.netbliprc');
  if (existsSync(home)) return home;

  return null;
}

/**
 * Load and parse config from disk (JSON).
 * Returns an empty object if no file found or parse fails.
 */
function loadFileConfig(path) {
  if (!path) return {};
  try {
    const raw = readFileSync(path, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.warn(`[netblip] Warning: could not parse config file at ${path}: ${err.message}`);
    return {};
  }
}

/**
 * Resolve final config: builtins < file config < env overrides < runtime opts
 *
 * Env vars supported:
 *   NETBLIP_LATENCY_URL
 *   NETBLIP_DOWNLOAD_URL
 *   NETBLIP_UPLOAD_URL
 *   NETBLIP_LATENCY_SAMPLES
 *   NETBLIP_UPLOAD_SIZE_MB
 */
function envOverrides() {
  const out = {};
  if (process.env.NETBLIP_PROVIDER)        out.provider       = process.env.NETBLIP_PROVIDER;
  if (process.env.NETBLIP_LATENCY_URL)     out.latencyUrl     = process.env.NETBLIP_LATENCY_URL;
  if (process.env.NETBLIP_DOWNLOAD_URL)    out.downloadUrl    = process.env.NETBLIP_DOWNLOAD_URL;
  if (process.env.NETBLIP_UPLOAD_URL)      out.uploadUrl      = process.env.NETBLIP_UPLOAD_URL;
  if (process.env.NETBLIP_LATENCY_SAMPLES) out.latencySamples = Number(process.env.NETBLIP_LATENCY_SAMPLES);
  if (process.env.NETBLIP_UPLOAD_SIZE_MB)  out.uploadSizeMB   = Number(process.env.NETBLIP_UPLOAD_SIZE_MB);
  for (const key of ['provider', 'latency', 'download', 'upload']) {
    const name = `NETBLIP_${key.toUpperCase()}_TIMEOUT_MS`;
    if (process.env[name]) out[`${key}TimeoutMs`] = Number(process.env[name]);
  }
  if (process.env.NETBLIP_SAVE_HISTORY)    out.saveHistory    = process.env.NETBLIP_SAVE_HISTORY !== '0';
  if (process.env.NETBLIP_HISTORY_FILE)    out.historyFile    = process.env.NETBLIP_HISTORY_FILE;
  if (process.env.NETBLIP_MEASUREMENT_MODE !== undefined) out.measurementMode = process.env.NETBLIP_MEASUREMENT_MODE;
  for (const [key, suffix] of Object.entries(ADAPTIVE_ENV)) {
    const value = process.env['NETBLIP_ADAPTIVE_' + suffix];
    if (value !== undefined) (out.adaptive ??= {})[key] = value.trim() ? Number(value) : NaN;
  }
  const enabled = process.env.NETBLIP_QUALITY_ENABLED;
  if (enabled !== undefined) {
    (out.connectionQuality ??= {}).enabled = enabled === '1' || enabled === 'true' ? true :
      enabled === '0' || enabled === 'false' ? false : enabled;
  }
  for (const [key, suffix] of Object.entries(QUALITY_ENV)) {
    const value = process.env['NETBLIP_QUALITY_' + suffix];
    if (value !== undefined) (out.connectionQuality ??= {})[key] = parseQualityInteger(value);
  }
  return out;
}

const MAX_UPLOAD_SIZE_MB = 100;
const MAX_LATENCY_SAMPLES = 100;
const MAX_TIMEOUT_MS = 300_000;

function validateNumber(name, value, { min, max, integer = false }) {
  if (typeof value !== 'number' || !Number.isFinite(value) ||
    value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new RangeError(`${name} must be ${integer ? 'an integer' : 'a number'} between ${min} and ${max}`);
  }
}

function mergeQualityLayer(target, layer) {
  if (!Object.hasOwn(layer, 'connectionQuality')) return;
  const quality = layer.connectionQuality;
  if (!quality || typeof quality !== 'object' ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(quality))) {
    throw new TypeError('connectionQuality must be a plain object');
  }
  for (const key of Reflect.ownKeys(quality)) {
    if (!Object.hasOwn(QUALITY_DEFAULTS, key)) throw new TypeError('Unknown connectionQuality option');
    const value = quality[key];
    if (key === 'enabled') {
      if (typeof value !== 'boolean') throw new TypeError('connectionQuality.enabled must be a boolean');
    } else {
      validateNumber('connectionQuality.' + key, value, {
        min: key === 'maxProbesPerStage' ? 1 : 100,
        max: key === 'maxProbesPerStage' ? 64 : 5000, integer: true,
      });
    }
    target[key] = value;
  }
}

function validateConfig(config) {
  if (typeof config.provider !== 'string' ||
    !['cloudflare', 'fast'].includes(config.provider.toLowerCase())) {
    throw new TypeError('provider must be "cloudflare" or "fast"');
  }
  validateNumber('latencySamples', config.latencySamples, {
    min: 1, max: MAX_LATENCY_SAMPLES, integer: true,
  });
  validateNumber('uploadSizeMB', config.uploadSizeMB, {
    min: 1 / (1024 * 1024), max: MAX_UPLOAD_SIZE_MB,
  });

  for (const name of ['providerTimeoutMs', 'latencyTimeoutMs', 'downloadTimeoutMs', 'uploadTimeoutMs']) {
    validateNumber(name, config[name], { min: 1, max: MAX_TIMEOUT_MS, integer: true });
  }

  for (const name of ['latencyUrl', 'downloadUrl', 'uploadUrl']) {
    const value = config[name];
    if (value === null || value === undefined) continue;
    if (typeof value !== 'string') throw new TypeError(`${name} must be an HTTP(S) URL`);
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      throw new TypeError(`${name} must be an HTTP(S) URL`);
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname ||
      (config.measurementMode === 'adaptive' && (parsed.username || parsed.password))) {
      throw new TypeError(`${name} must be an HTTP(S) URL`);
    }
  }

  if (typeof config.saveHistory !== 'boolean') {
    throw new TypeError('saveHistory must be a boolean');
  }
  if (config.historyFile !== null && config.historyFile !== undefined &&
    (typeof config.historyFile !== 'string' || !config.historyFile.trim())) {
    throw new TypeError('historyFile must be a non-empty path string or null');
  }
  if (config.onProgress !== undefined && typeof config.onProgress !== 'function') {
    throw new TypeError('onProgress must be a function');
  }

  // Snapshot enabled stage order before discovery/progress callbacks. Spreading
  // also exposes sparse entries to the existing validation below.
  if (config.connectionQuality.enabled && Array.isArray(config.stages)) config.stages = [...config.stages];
  const validStages = ['latency', 'download', 'upload'];
  if (!Array.isArray(config.stages) || config.stages.length === 0 ||
    config.stages.some((stage) => !validStages.includes(stage)) ||
    new Set(config.stages).size !== config.stages.length) {
    throw new TypeError('stages must be a non-empty array of unique latency, download, upload values');
  }
  if (config.saveHistory && config.stages.length !== validStages.length) {
    throw new Error('Saving history requires all latency, download, and upload stages');
  }

  if (!['fixed', 'adaptive'].includes(config.measurementMode)) throw new TypeError('Invalid measurementMode');
  if (config.connectionQuality.enabled && config.measurementMode !== 'adaptive') {
    throw new TypeError('connectionQuality requires adaptive measurement mode');
  }
  for (const [key, value] of Object.entries(config.adaptive)) {
    const min = key === 'durationMs' ? 250 : key === 'warmupDurationMs' ? 0 : 1;
    const max = key.endsWith('DurationMs') || key === 'durationMs' ? 30000 : key === 'maxUploadProbeBytes' ? 8388608 : 104857600;
    validateNumber('adaptive.' + key, value, { min, max, integer: true });
  }
  if (config.measurementMode === 'adaptive') {
    for (const stage of ['download', 'upload']) {
      if (config.stages.includes(stage) && config.adaptive.durationMs + config.adaptive.warmupDurationMs >= config[stage + 'TimeoutMs']) {
        throw new RangeError('Adaptive duration plus warmup must be below ' + stage + ' timeout');
      }
    }
  }
  return config;
}

/**
 * Resolve the full config, merging all layers.
 * @param {object} [runtimeOpts] - options passed directly to speedtest()
 * @returns {object} merged config
 */
export function resolveConfig(runtimeOpts = {}) {
  const filePath = findConfigFile();
  const fileConfig = loadFileConfig(filePath);

  const env = envOverrides();
  const adaptive = { ...ADAPTIVE_DEFAULTS };
  const connectionQuality = { ...QUALITY_DEFAULTS };
  for (const layer of [fileConfig ?? {}, env, runtimeOpts ?? {}]) {
    mergeQualityLayer(connectionQuality, layer);
    if (!Object.hasOwn(layer, 'adaptive')) continue;
    const value = layer.adaptive;
    if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new TypeError('adaptive must be an object');
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(ADAPTIVE_DEFAULTS, key)) throw new TypeError('Unknown adaptive option: ' + key);
      adaptive[key] = value[key];
    }
  }
  return validateConfig({
    ...BUILTIN_DEFAULTS,
    ...fileConfig,
    ...env,
    ...runtimeOpts,
    adaptive,
    connectionQuality,
  });
}
