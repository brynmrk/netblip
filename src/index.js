import { measureAdaptiveDownload } from './adaptive-download.js';
import { measureAdaptiveUpload } from './adaptive-upload.js';
import { measureLatency } from './latency.js';
import { measureDownload } from './download.js';
import { measureUpload } from './upload.js';
import { resolveConfig } from './config.js';
import { resolveProvider } from './providers.js';
import { saveResult, loadHistory, computeTrends } from './history.js';

export { loadHistory, computeTrends };

/**
 * Run a speed test, optionally selecting individual measurement stages.
 *
 * @param {object} [opts]
 * @param {string}  [opts.provider='cloudflare']  - 'cloudflare' | 'fast'
 * @param {string}  [opts.latencyUrl]   - overrides provider latency URL
 * @param {string}  [opts.downloadUrl]  - overrides provider download URL
 * @param {string}  [opts.uploadUrl]    - overrides provider upload URL
 * @param {number}  [opts.latencySamples=5]
 * @param {number}  [opts.uploadSizeMB=10]
 * @param {string[]} [opts.stages=['latency','download','upload']] - measure only selected stages
 * @param {AbortSignal} [opts.signal] - cancel the entire speed test
 * @param {number} [opts.providerTimeoutMs=15000]
 * @param {number} [opts.latencyTimeoutMs=15000]
 * @param {number} [opts.downloadTimeoutMs=60000]
 * @param {number} [opts.uploadTimeoutMs=60000]
 * @param {function} [opts.onProgress]  called with { stage: 'latency'|'download'|'upload', provider?: string }
 * @returns {Promise<NetblipResult>}
 */
export async function speedtest(opts = {}) {
  const config = resolveConfig(opts);
  const {
    provider,
    latencySamples,
    uploadSizeMB,
    stages,
    signal,
    providerTimeoutMs,
    latencyTimeoutMs,
    downloadTimeoutMs,
    uploadTimeoutMs,
    saveHistory,
    historyFile,
    onProgress,
  } = config;

  // Resolve provider URLs, then let explicit URL overrides win
  const providerUrls = await resolveProvider(provider, { signal, timeoutMs: providerTimeoutMs });
  const latencyUrl  = config.latencyUrl  ?? providerUrls.latencyUrl;
  const downloadUrl = config.downloadUrl ?? providerUrls.downloadUrl;
  const uploadUrl   = config.uploadUrl   ?? providerUrls.uploadUrl;
  const uploadNote  = providerUrls._uploadNote ?? null;
  const actualProvider = providerUrls.provider ?? provider;

  const notify = (stage) => onProgress?.({ stage, provider: actualProvider });

  const measurements = {};
  const adaptive = config.measurementMode === 'adaptive';

  for (const stage of stages) {
    notify(stage);
    if (stage === 'latency') {
      measurements.latency = await measureLatency(latencyUrl, latencySamples, {
        signal,
        timeoutMs: latencyTimeoutMs,
      });
    } else if (stage === 'download') {
      measurements.download = adaptive ? await measureAdaptiveDownload(downloadUrl, {
        ...config.adaptive, signal, timeoutMs: downloadTimeoutMs,
        builtinCloudflare: actualProvider === 'cloudflare' && config.downloadUrl == null,
      }) : await measureDownload(downloadUrl, {
        signal,
        timeoutMs: downloadTimeoutMs,
      });
    } else {
      measurements.upload = adaptive ? await measureAdaptiveUpload(uploadUrl, {
        ...config.adaptive, signal, timeoutMs: uploadTimeoutMs,
      }) : await measureUpload(uploadUrl, uploadSizeMB, {
        signal,
        timeoutMs: uploadTimeoutMs,
      });
    }
  }

  const result = { ...measurements, unit: 'Mbps', provider: actualProvider };
  if (uploadNote && stages.includes('upload')) result._uploadNote = uploadNote;

  if (saveHistory) {
    saveResult(result, historyFile, adaptive ? {
      mode: 'adaptive', version: 1, provider: actualProvider,
      durationMs: config.adaptive.durationMs,
      warmupDurationMs: config.adaptive.warmupDurationMs,
      maxDownloadBytes: config.adaptive.maxDownloadBytes,
      maxUploadBytes: config.adaptive.maxUploadBytes,
      maxUploadProbeBytes: Math.min(config.adaptive.maxUploadProbeBytes, config.adaptive.maxUploadBytes),
      latencySamples,
      endpoints: {
        latency: config.latencyUrl != null ? 'custom' : actualProvider,
        download: config.downloadUrl != null ? 'custom' : actualProvider,
        upload: config.uploadUrl != null ? 'custom' : 'cloudflare',
      },
    } : undefined);
  }

  return result;
}

/**
 * @typedef {object} NetblipResult
 * @property {number} [download] - Download speed in Mbps, omitted when not selected
 * @property {number} [upload] - Upload speed in Mbps, omitted when not selected
 * @property {{ avg: number, min: number, max: number, jitter: number }} [latency] - Omitted when not selected
 * @property {string} unit       - Always 'Mbps'
 * @property {string} provider   - Provider used for the test
 * @property {string} [_uploadNote] - Note when upload falls back to a different provider
 */

// Default export for convenience: import netblip from 'netblip'
export default { speedtest, loadHistory, computeTrends };
