import { measureAdaptiveDownload } from './adaptive-download.js';
import { measureAdaptiveUpload } from './adaptive-upload.js';
import { measureLatency } from './latency.js';
import { measureDownload } from './download.js';
import { measureUpload } from './upload.js';
import { resolveConfig } from './config.js';
import { resolveProvider } from './providers.js';
import { saveResult, loadHistory, computeTrends } from './history.js';
import { createLatencyProbeRunner, collectQualityIdle, latencyProbeMethod } from './latency-probe.js';
import { buildQualityResult, idleQualityObservations, qualityEndpointCategories } from './connection-quality.js';
import { NetworkAbortError } from './network.js';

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
 * @param {number}  [opts.uploadSizeMB=10] - Fixed-mode payload in MiB (1 byte–100 MiB)
 * @param {'fixed'|'adaptive'} [opts.measurementMode='fixed']
 * @param {object} [opts.adaptive] - Per-field merged adaptive settings
 * @param {number} [opts.adaptive.durationMs=5000] - Integer 250–30000 per throughput stage
 * @param {number} [opts.adaptive.warmupDurationMs=0] - Integer 0–30000; shares budgets
 * @param {number} [opts.adaptive.maxDownloadBytes=52428800] - Integer 1–104857600
 * @param {number} [opts.adaptive.maxUploadBytes=20971520] - Integer 1–104857600 attempted bytes
 * @param {number} [opts.adaptive.maxUploadProbeBytes=8388608] - Integer 1–8388608, capped by upload budget
 * @param {object} [opts.connectionQuality] - Opt-in adaptive-only HTTP probe quality
 * @param {boolean} [opts.connectionQuality.enabled=false]
 * @param {number} [opts.connectionQuality.sampleIntervalMs=250] - Integer 100–5000
 * @param {number} [opts.connectionQuality.probeTimeoutMs=1000] - Integer 100–5000
 * @param {number} [opts.connectionQuality.maxProbesPerStage=32] - Integer 1–64
 * @param {boolean} [opts.saveHistory=false] - Requires all three stages
 * @param {string} [opts.historyFile] - Custom history path
 * @param {string[]} [opts.stages=['latency','download','upload']] - measure only selected stages
 * @param {AbortSignal} [opts.signal] - cancel the entire speed test
 * @param {number} [opts.providerTimeoutMs=15000]
 * @param {number} [opts.latencyTimeoutMs=15000]
 * @param {number} [opts.downloadTimeoutMs=60000]
 * @param {number} [opts.uploadTimeoutMs=60000]
 * @param {function} [opts.onProgress]  called with { stage: 'latency'|'download'|'upload', provider?: string }
 * Adaptive duration plus warmup must be below each selected throughput timeout.
 * Rejects with NETBLIP_TIMEOUT, NETBLIP_ABORTED or NETBLIP_NO_SAMPLE (adaptive)
 * and a stage field for those errors. Methodology is persisted only in history.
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
  const qualityEnabled = config.connectionQuality.enabled;
  const runner = qualityEnabled ? createLatencyProbeRunner() : null;
  const probeMethod = qualityEnabled ? latencyProbeMethod(latencyUrl) : null;
  const categories = qualityEnabled ? qualityEndpointCategories(actualProvider, config) : null;
  const phases = qualityEnabled ? {} : null;
  const loadedLatency = qualityEnabled ? {
    runner, url: latencyUrl,
    sampleIntervalMs: config.connectionQuality.sampleIntervalMs,
    probeTimeoutMs: config.connectionQuality.probeTimeoutMs,
    maxProbesPerStage: config.connectionQuality.maxProbesPerStage,
  } : null;

  for (const stage of stages) {
    notify(stage);
    if (qualityEnabled) {
      const identity = { probeUrl: latencyUrl, probeMethod };
      if (stage === 'latency') {
        const collected = await collectQualityIdle(latencyUrl, latencySamples, {
          runner, signal, timeoutMs: latencyTimeoutMs,
          probeTimeoutMs: config.connectionQuality.probeTimeoutMs,
        });
        measurements.latency = collected.latency;
        phases.latency = { ...identity, observations: idleQualityObservations(collected) };
      } else {
        const measured = stage === 'download' ? await measureAdaptiveDownload(downloadUrl, {
          ...config.adaptive, signal, timeoutMs: downloadTimeoutMs,
          builtinCloudflare: actualProvider === 'cloudflare' && config.downloadUrl == null,
          loadedLatency,
        }) : await measureAdaptiveUpload(uploadUrl, {
          ...config.adaptive, signal, timeoutMs: uploadTimeoutMs, loadedLatency,
        });
        measurements[stage] = measured.mbps;
        phases[stage] = { ...identity, observations: measured.loaded, loadEndpoint: categories[stage] };
      }
      // A stage can resolve just before cancellation is observed in this
      // continuation. Do not return a quality result or save history after
      // that cancellation, even when this was the final selected stage.
      if (signal?.aborted) throw new NetworkAbortError(stage, signal.reason);
      continue;
    }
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
  if (qualityEnabled) result.quality = buildQualityResult({ stages, probeEndpoint: categories.probeEndpoint, probeMethod, phases });

  if (saveHistory) {
    saveResult(result, historyFile, adaptive ? {
      mode: 'adaptive', version: qualityEnabled ? 2 : 1, provider: actualProvider,
      durationMs: config.adaptive.durationMs,
      warmupDurationMs: config.adaptive.warmupDurationMs,
      maxDownloadBytes: config.adaptive.maxDownloadBytes,
      maxUploadBytes: config.adaptive.maxUploadBytes,
      maxUploadProbeBytes: Math.min(config.adaptive.maxUploadProbeBytes, config.adaptive.maxUploadBytes),
      latencySamples,
      ...(qualityEnabled ? { connectionQuality: {
        version: 1, ...config.connectionQuality, minimumSuccessfulSamples: 3,
        probeMethod, probeEndpoint: categories.probeEndpoint,
        pathRelations: { download: result.quality.download.pathRelation, upload: result.quality.upload.pathRelation },
      } } : {}),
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
 * @property {object} [quality] - Opt-in connection quality v1, HTTP latency in ms; selected phases only
 * @property {string} [_uploadNote] - Note when upload falls back to a different provider
 */

// Default export for convenience: import netblip from 'netblip'
export default { speedtest, loadHistory, computeTrends };
