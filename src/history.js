import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { mutate, readBounded, replaceJson, clearExisting, HISTORY_LIMIT } from './persistence.js';
import { homedir } from 'os';
import { isQualityHistory, hasFullHistoryMeasurement, qualityHistoryKey, aggregateQualityHistory, meanHistoryValues } from './quality-history.js';

/**
 * Default history file location: ~/.netblip/history.json
 * Can be overridden via NETBLIP_HISTORY_FILE env var or config.
 */
export function getHistoryPath(configPath) {
  if (configPath) return configPath;
  if (process.env.NETBLIP_HISTORY_FILE) return process.env.NETBLIP_HISTORY_FILE;
  return join(homedir(), '.netblip', 'history.json');
}

/**
 * Load history from disk. Returns [] if file doesn't exist or is corrupt.
 */
export function loadHistory(historyPath) {
  const path = getHistoryPath(historyPath);
  if (!existsSync(path)) return [];
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Append a result entry to the history file.
 * @param {object} result - NetblipResult
 * @param {string} [historyPath]
 */
export function saveResult(result, historyPath, methodology) {
  const path = getHistoryPath(historyPath);

  mutate(path, target => {
    const raw = readBounded(target, HISTORY_LIMIT);
    const history = raw === null ? [] : JSON.parse(raw, (_key, value) => {
      if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Invalid non-finite history number; archive or explicitly clear before retrying');
      return value;
    });
    if (!Array.isArray(history)) throw new Error('Invalid history array; archive or explicitly clear before retrying');
    history.push({ ...result, ...(methodology ? { methodology } : {}), timestamp: new Date().toISOString() });
    replaceJson(target, history, HISTORY_LIMIT);
  });
  return path;
}

export function clearHistory(historyPath) {
  clearExisting(getHistoryPath(historyPath));
}

/**
 * Compute trends from history entries.
 * Returns averages + a simple direction indicator.
 *
 * @param {object[]} entries
 * @returns {object|null}
 */
export function selectHistoryCohort(entries) {
  if (!Array.isArray(entries) || !entries.length) return [];
  entries = entries.filter(entry => entry && typeof entry === 'object' && !Array.isArray(entry));
  if (!entries.length) return [];
  const latest = entries[entries.length - 1];
  if (isQualityHistory(latest)) {
    const key = qualityHistoryKey(latest);
    return key === null ? [latest] : entries.filter(entry => qualityHistoryKey(entry) === key);
  }
  // A malformed quality record cannot be interpreted as fixed or v1.
  entries = entries.filter(entry => !isQualityHistory(entry));
  const metadata = latest.methodology;
  if (!metadata || metadata.mode === 'fixed') return entries.filter(e => !e.methodology || e.methodology.mode === 'fixed');
  if (metadata.mode !== 'adaptive' || metadata.version !== 1 || !metadata.endpoints || Object.values(metadata.endpoints).includes('custom')) return [latest];
  function key(m) {
    if (!m || m.mode !== 'adaptive' || m.version !== 1 || !m.endpoints ||
      !['cloudflare', 'fast'].includes(m.provider) ||
      !['latency', 'download', 'upload'].every(stage => ['cloudflare', 'fast'].includes(m.endpoints[stage])) ||
      !['durationMs', 'warmupDurationMs', 'maxDownloadBytes', 'maxUploadBytes', 'maxUploadProbeBytes', 'latencySamples'].every(k => Number.isSafeInteger(m[k]))) return null;
    return JSON.stringify([m.mode, m.version, m.provider, m.durationMs, m.warmupDurationMs,
      m.maxDownloadBytes, m.maxUploadBytes, m.maxUploadProbeBytes, m.latencySamples,
      m.endpoints.latency, m.endpoints.download, m.endpoints.upload]);
  }
  const latestKey = key(metadata);
  return latestKey === null ? [latest] : entries.filter(e => key(e.methodology) === latestKey);
}

export function computeTrends(entries) {
  entries = selectHistoryCohort(entries);
  if (!entries || entries.length === 0) return null;
  if (isQualityHistory(entries.at(-1)) && !entries.every(hasFullHistoryMeasurement)) return null;
  const quality = aggregateQualityHistory(entries);
  const qualityBearing = isQualityHistory(entries.at(-1));

  const avg = qualityBearing ? meanHistoryValues : (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  function roundSpeed(value) {
    return qualityBearing && Math.abs(value) >= 2 ** 46 ? value : Math.round(value * 100) / 100;
  }
  // Avoid spreading arbitrarily long persisted quality histories into a
  // function call. Preserve the legacy calculations for disabled cohorts.
  function extrema(values, minimum) {
    if (!qualityBearing) return minimum ? Math.min(...values) : Math.max(...values);
    return values.reduce((bound, value) => minimum ? Math.min(bound, value) : Math.max(bound, value), values[0]);
  }
  const trend = (arr) => {
    if (arr.length < 2) return 'stable';
    const half = Math.floor(arr.length / 2);
    const first = avg(arr.slice(0, half));
    const second = avg(arr.slice(half));
    const delta = ((second - first) / first) * 100;
    if (delta > 5) return 'improving';
    if (delta < -5) return 'declining';
    return 'stable';
  };

  // For latency, lower is better — invert the trend direction
  const invertTrend = (t) => t === 'improving' ? 'declining' : t === 'declining' ? 'improving' : 'stable';

  const downloads = entries.map((e) => e.download);
  const uploads = entries.map((e) => e.upload);
  const latencies = entries.map((e) => e.latency.avg);

  return {
    count: entries.length,
    oldest: entries[0].timestamp,
    newest: entries[entries.length - 1].timestamp,
    download: {
      avg: roundSpeed(avg(downloads)),
      min: extrema(downloads, true),
      max: extrema(downloads, false),
      trend: trend(downloads),
    },
    upload: {
      avg: roundSpeed(avg(uploads)),
      min: extrema(uploads, true),
      max: extrema(uploads, false),
      trend: trend(uploads),
    },
    latency: {
      avg: Math.round(avg(latencies)),
      min: extrema(latencies, true),
      max: extrema(latencies, false),
      trend: invertTrend(trend(latencies)), // higher latency = worse = declining
    },
    unit: 'Mbps',
    ...(quality ? { quality } : {}),
  };
}

// Select comparable runs before applying the rolling window.
export function watchHistorySummary(entries) {
  const cohort = selectHistoryCohort(entries);
  const recent = cohort.slice(-5);
  return { recent, excluded: (Array.isArray(entries) ? entries.length : 0) - cohort.length, trends: computeTrends(recent) };
}
