import { measureLatency } from './latency.js';
import { measureDownload } from './download.js';
import { measureUpload } from './upload.js';
import { resolveConfig } from './config.js';
import { resolveProvider } from './providers.js';
import { saveResult, loadHistory, computeTrends } from './history.js';

export { loadHistory, computeTrends };

/**
 * Run a full speed test.
 *
 * @param {object} [opts]
 * @param {string}  [opts.provider='cloudflare']  - 'cloudflare' | 'fast'
 * @param {string}  [opts.latencyUrl]   - overrides provider latency URL
 * @param {string}  [opts.downloadUrl]  - overrides provider download URL
 * @param {string}  [opts.uploadUrl]    - overrides provider upload URL
 * @param {number}  [opts.latencySamples=5]
 * @param {number}  [opts.uploadSizeMB=10]
 * @param {function} [opts.onProgress]  called with { stage: 'latency'|'download'|'upload', provider?: string }
 * @returns {Promise<NetblipResult>}
 */
export async function speedtest(opts = {}) {
  const config = resolveConfig(opts);
  const {
    provider,
    latencySamples,
    uploadSizeMB,
    saveHistory,
    historyFile,
    onProgress,
  } = config;

  // Resolve provider URLs, then let explicit URL overrides win
  const providerUrls = await resolveProvider(provider);
  const latencyUrl  = config.latencyUrl  ?? providerUrls.latencyUrl;
  const downloadUrl = config.downloadUrl ?? providerUrls.downloadUrl;
  const uploadUrl   = config.uploadUrl   ?? providerUrls.uploadUrl;
  const uploadNote  = providerUrls._uploadNote ?? null;
  const actualProvider = providerUrls.provider ?? provider;

  const notify = (stage) => onProgress?.({ stage, provider: actualProvider });

  notify('latency');
  const latency = await measureLatency(latencyUrl, latencySamples);

  notify('download');
  const download = await measureDownload(downloadUrl);

  notify('upload');
  const upload = await measureUpload(uploadUrl, uploadSizeMB);

  const result = { download, upload, latency, unit: 'Mbps', provider: actualProvider };
  if (uploadNote) result._uploadNote = uploadNote;

  if (saveHistory) {
    saveResult(result, historyFile);
  }

  return result;
}

/**
 * @typedef {object} NetblipResult
 * @property {number} download   - Download speed in Mbps
 * @property {number} upload     - Upload speed in Mbps
 * @property {{ avg: number, min: number, max: number, jitter: number }} latency
 * @property {string} unit       - Always 'Mbps'
 * @property {string} provider   - Provider used for the test
 * @property {string} [_uploadNote] - Note when upload falls back to a different provider
 */

// Default export for convenience: import netblip from 'netblip'
export default { speedtest, loadHistory, computeTrends };
