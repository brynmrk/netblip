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

/**
 * Resolve the full config, merging all layers.
 * @param {object} [runtimeOpts] - options passed directly to speedtest()
 * @returns {object} merged config
 */
export function resolveConfig(runtimeOpts = {}) {
  const filePath = findConfigFile();
  const fileConfig = loadFileConfig(filePath);

  return {
    ...BUILTIN_DEFAULTS,
    ...fileConfig,
    ...envOverrides(),
    ...runtimeOpts,
  };
}
