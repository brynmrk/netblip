import { measureLatency } from './latency.js';
import { measureDownload } from './download.js';
import { measureUpload } from './upload.js';
import { resolveConfig } from './config.js';

/**
 * Run a full speed test.
 *
 * @param {object} [opts]
 * @param {string}  [opts.latencyUrl]
 * @param {string}  [opts.downloadUrl]
 * @param {string}  [opts.uploadUrl]
 * @param {number}  [opts.latencySamples=5]
 * @param {number}  [opts.uploadSizeMB=10]
 * @param {function} [opts.onProgress]  called with { stage: 'latency'|'download'|'upload' }
 * @returns {Promise<NetblipResult>}
 */
export async function speedtest(opts = {}) {
  const {
    latencyUrl,
    downloadUrl,
    uploadUrl,
    latencySamples,
    uploadSizeMB,
    onProgress,
  } = resolveConfig(opts);

  const notify = (stage) => onProgress?.({ stage });

  notify('latency');
  const latency = await measureLatency(latencyUrl, latencySamples);

  notify('download');
  const download = await measureDownload(downloadUrl);

  notify('upload');
  const upload = await measureUpload(uploadUrl, uploadSizeMB);

  return { download, upload, latency, unit: 'Mbps' };
}

/**
 * @typedef {object} NetblipResult
 * @property {number} download  - Download speed in Mbps
 * @property {number} upload    - Upload speed in Mbps
 * @property {{ avg: number, min: number, max: number, jitter: number }} latency
 * @property {string} unit      - Always 'Mbps'
 */
