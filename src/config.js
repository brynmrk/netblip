import { readFileSync, existsSync } from 'fs';
import { resolve, join } from 'path';
import { homedir } from 'os';

/**
 * Built-in defaults
 */
export const BUILTIN_DEFAULTS = {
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
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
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

  const validStages = ['latency', 'download', 'upload'];
  if (!Array.isArray(config.stages) || config.stages.length === 0 ||
    config.stages.some((stage) => !validStages.includes(stage)) ||
    new Set(config.stages).size !== config.stages.length) {
    throw new TypeError('stages must be a non-empty array of unique latency, download, upload values');
  }
  if (config.saveHistory && config.stages.length !== validStages.length) {
    throw new Error('Saving history requires all latency, download, and upload stages');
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

  return validateConfig({
    ...BUILTIN_DEFAULTS,
    ...fileConfig,
    ...envOverrides(),
    ...runtimeOpts,
  });
}
