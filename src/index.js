import { measureLatency } from './latency.js';
import { measureDownload } from './download.js';
import { measureUpload } from './upload.js';

/**
 * Default endpoints (Cloudflare Speed Test — public, no auth required)
 */
const DEFAULTS = {
  latencyUrl:  'https://speed.cloudflare.com/__down?bytes=0',
  downloadUrl: 'https://speed.cloudflare.com/__down?bytes=25000000', // 25 MB
  uploadUrl:   'https://speed.cloudflare.com/__up',
};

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
    latencyUrl   = DEFAULTS.latencyUrl,
    downloadUrl  = DEFAULTS.downloadUrl,
    uploadUrl    = DEFAULTS.uploadUrl,
    latencySamples = 5,
    uploadSizeMB   = 10,
    onProgress,
  } = opts;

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
