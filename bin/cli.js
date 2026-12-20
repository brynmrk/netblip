#!/usr/bin/env node
import { speedtest, loadHistory, computeTrends } from '../src/index.js';
import { getHistoryPath, selectHistoryCohort, watchHistorySummary } from '../src/history.js';
import { PROVIDERS } from '../src/providers.js';
import { resolveConfig, parseQualityInteger } from '../src/config.js';
import { formatQuality, formatQualityTrends } from '../src/quality-output.js';
import { isQualityHistory, meanHistoryValues } from '../src/quality-history.js';
import { existsSync, writeFileSync } from 'fs';

const args = process.argv.slice(2);

function getFlag(name) {
  const idx = args.indexOf(name);
  if (idx === -1) return null;
  return args[idx + 1] ?? null;
}

const watchRaw = getFlag('--watch');
const flags = {
  save:     args.includes('--save'),
  history:  args.includes('--history') || args.includes('--trends'),
  clear:    args.includes('--clear'),
  help:     args.includes('--help') || args.includes('-h'),
  provider: getFlag('--provider'),
  watch:    args.includes('--watch'),
  watchInterval: watchRaw !== null ? Math.max(10, parseInt(watchRaw, 10) || 60) : 60,
  alertBelow: getFlag('--alert-below') ? parseFloat(getFlag('--alert-below')) : null,
};
const selectedStages = args.includes('--only')
  ? (getFlag('--only') ?? '').split(',').map((stage) => stage.trim())
  : null;

let cliConfig;
const adaptiveOverrides = {};
const modeOverrides = {};
const qualityOverrides = {};
try {
  const qualityFlags = {
    '--quality-interval-ms': 'sampleIntervalMs',
    '--quality-probe-timeout-ms': 'probeTimeoutMs',
    '--quality-max-probes': 'maxProbesPerStage',
  };
  const enableFlags = ['--connection-quality', '--no-connection-quality'];
  const knownQualityFlags = [...enableFlags, ...Object.keys(qualityFlags)];
  if (args.some(arg => knownQualityFlags.some(flag => arg.startsWith(flag + '=')))) {
    throw new Error('Quality flags require separate values (or no value for enable/disable)');
  }
  const enableCount = args.filter(arg => enableFlags.includes(arg)).length;
  if (enableCount > 1) throw new Error('Duplicate or conflicting connection quality flags');
  if (enableCount === 1) qualityOverrides.enabled = args.includes('--connection-quality');
  for (const [flag, key] of Object.entries(qualityFlags)) {
    if (!args.includes(flag)) continue;
    if (args.filter(arg => arg === flag).length !== 1) throw new Error('Duplicate option: ' + flag);
    qualityOverrides[key] = parseQualityInteger(getFlag(flag));
  }
  for (const [flag, key] of Object.entries({
    '--duration-ms': 'durationMs', '--warmup-duration-ms': 'warmupDurationMs',
    '--max-download-bytes': 'maxDownloadBytes', '--max-upload-bytes': 'maxUploadBytes',
    '--max-upload-probe-bytes': 'maxUploadProbeBytes',
  })) {
    if (args.includes(flag)) {
      if (args.filter(arg => arg === flag).length !== 1) throw new Error('Duplicate option: ' + flag);
      const raw = getFlag(flag);
      adaptiveOverrides[key] = raw && /^\d+$/.test(raw) ? Number(raw) : NaN;
    }
  }
  if (args.includes('--measurement-mode')) {
    if (args.filter(arg => arg === '--measurement-mode').length !== 1) throw new Error('Duplicate measurement mode');
    modeOverrides.measurementMode = getFlag('--measurement-mode');
  }
  if (args.includes('--adaptive')) {
    if (args.includes('--measurement-mode') && modeOverrides.measurementMode !== 'adaptive') throw new Error('Conflicting measurement modes');
    modeOverrides.measurementMode = 'adaptive';
  }
  cliConfig = resolveConfig({
    ...modeOverrides, adaptive: adaptiveOverrides, connectionQuality: qualityOverrides,
    ...(flags.provider ? { provider: flags.provider } : {}),
    ...(selectedStages ? { stages: selectedStages } : {}),
  });
} catch (err) {
  console.error(`\n  ❌ Invalid configuration: ${err.message}\n`);
  process.exit(1);
}
const historyPath = getHistoryPath(cliConfig.historyFile);

if (flags.watch && cliConfig.stages.length !== 3) {
  console.error('\n  ❌ --only cannot be combined with --watch (watch mode saves full measurements).\n');
  process.exit(1);
}

if (flags.help) {
  console.log(`
  netblip — internet speed test

  Usage:
    npx netblip                        Run a speed test (results not saved)
    npx netblip --provider fast        Use fast.com (Netflix) as test provider
    npx netblip --provider cloudflare  Use Cloudflare (default)
    npx netblip --adaptive             Opt in to adaptive measurement
    npx netblip --measurement-mode fixed|adaptive
    --duration-ms, --warmup-duration-ms, --max-download-bytes,
    --max-upload-bytes, --max-upload-probe-bytes
    npx netblip --adaptive --connection-quality  Opt in to HTTP connection quality
    --no-connection-quality       Explicitly disable quality
    --quality-interval-ms 250     Probe interval (100–5000 ms)
    --quality-probe-timeout-ms 1000  Probe timeout (100–5000 ms)
    --quality-max-probes 32       Per-load-stage cap (1–64)
    Quality requires adaptive mode; at least 3 successes for metrics.
    npx netblip --save                 Run and save result to history
    npx netblip --only download        Measure only download speed
    npx netblip --only latency,upload  Measure selected stages (no history)
    npx netblip --history              Show historical results and trends
    npx netblip --clear                Clear saved history
    npx netblip --watch [seconds]      Run continuously (default: every 60s, min 10s)
    npx netblip --watch 30             Run every 30 seconds
    npx netblip --watch --alert-below 10   Alert when download drops below 10 Mbps
    npx netblip --help                 Show this help

  Providers:
    cloudflare  (default) — Cloudflare speed.cloudflare.com
    fast                  — Netflix fast.com CDN (upload falls back to Cloudflare)

  Config:
    netblip.config.json (project) or ~/.netbliprc (global)
    See netblip.config.example.json for all options.

  Env vars:
    NETBLIP_MEASUREMENT_MODE  fixed|adaptive
    NETBLIP_ADAPTIVE_DURATION_MS, NETBLIP_ADAPTIVE_WARMUP_DURATION_MS
    NETBLIP_ADAPTIVE_MAX_DOWNLOAD_BYTES, NETBLIP_ADAPTIVE_MAX_UPLOAD_BYTES
    NETBLIP_ADAPTIVE_MAX_UPLOAD_PROBE_BYTES
    NETBLIP_QUALITY_ENABLED  0|1|true|false
    NETBLIP_QUALITY_INTERVAL_MS, NETBLIP_QUALITY_PROBE_TIMEOUT_MS
    NETBLIP_QUALITY_MAX_PROBES
    NETBLIP_PROVIDER         Provider name (cloudflare|fast)
    NETBLIP_SAVE_HISTORY=1   Always save results
    NETBLIP_HISTORY_FILE     Custom history file path
`);
  process.exit(0);
}

// --- Show history/trends ---
if (flags.history) {
  const history = loadHistory(historyPath);

  if (history.length === 0) {
    console.log('\n  No history yet. Run with --save to start tracking.\n');
    process.exit(0);
  }

  const cohort = selectHistoryCohort(history);
  const trends = computeTrends(cohort);
  if (!trends) {
    console.log('\n  No complete comparable history measurements.\n');
    process.exit(0);
  }
  const latest = cohort.at(-1);
  if (history.some(e => e?.methodology?.mode === 'adaptive' || isQualityHistory(e))) {
    const label = isQualityHistory(latest) ? (trends.quality ? 'adaptive + quality' : 'quality (unrecognized metadata)') : (latest.methodology?.mode ?? 'fixed');
    console.log('  Cohort: ' + label + ' | Excluded: ' + (history.length - cohort.length));
  }
  const TREND_ICON = { improving: '📈', declining: '📉', stable: '➡️ ' };

  console.log(`\n  netblip — history & trends (${trends.count} runs)\n`);
  console.log(`  Period : ${trends.oldest.slice(0, 10)} → ${trends.newest.slice(0, 10)}`);
  console.log();
  console.log(`  📥 Download  avg ${trends.download.avg} Mbps  (min ${trends.download.min} / max ${trends.download.max})  ${TREND_ICON[trends.download.trend]} ${trends.download.trend}`);
  console.log(`  📤 Upload    avg ${trends.upload.avg} Mbps  (min ${trends.upload.min} / max ${trends.upload.max})  ${TREND_ICON[trends.upload.trend]} ${trends.upload.trend}`);
  console.log(`  🏓 Latency   avg ${trends.latency.avg}ms  (min ${trends.latency.min}ms / max ${trends.latency.max}ms)  ${TREND_ICON[trends.latency.trend]} ${trends.latency.trend}`);
  console.log();

  if (trends.quality) console.log(formatQualityTrends(trends.quality, trends.count));
  else if (isQualityHistory(latest)) console.log('  Connection quality history unavailable (unrecognized metadata)');

  // Last 5 entries
  const recent = cohort.slice(-5);
  console.log('  Recent runs:');
  for (const e of recent) {
    console.log(`    ${e.timestamp.slice(0, 16).replace('T', ' ')}  ↓ ${e.download} Mbps  ↑ ${e.upload} Mbps  ◉ ${e.latency.avg}ms`);
  }
  console.log();
  process.exit(0);
}

// --- Clear history ---
if (flags.clear) {
  // Clearing history before the first saved run must succeed without creating a file.
  if (existsSync(historyPath)) writeFileSync(historyPath, '[]', 'utf8');
  console.log(`\n  ✅ History cleared: ${historyPath}\n`);
  process.exit(0);
}

// --- Validate provider flag ---
if (flags.provider && !PROVIDERS.includes(flags.provider.toLowerCase())) {
  console.error(`\n  ❌ Unknown provider "${flags.provider}". Available: ${PROVIDERS.join(', ')}\n`);
  process.exit(1);
}

// --- Watch mode ---
if (flags.watch) {
  const interval = flags.watchInterval;
  const providerName = cliConfig.provider.toLowerCase();
  const PROVIDER_LABELS = { cloudflare: 'Cloudflare', fast: 'fast.com (Netflix)' };
  const STAGES = {
    latency:  '🏓 Measuring latency...',
    download: '📥 Testing download...',
    upload:   '📤 Testing upload...',
  };
  const TREND_ICON = { improving: '📈', declining: '📉', stable: '➡️ ' };

  console.log(`\n  netblip — watch mode  [${PROVIDER_LABELS[providerName] ?? providerName}]`);
  console.log(`  Interval : ${interval}s${flags.alertBelow !== null ? `  |  Alert below : ${flags.alertBelow} Mbps download` : ''}`);
  console.log('  Press Ctrl+C to stop\n');

  let runCount = 0;
  const controller = new AbortController();

  const runOnce = async () => {
    runCount++;
    const ts = new Date().toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    process.stdout.write(`  ─── Run #${runCount}  ${ts} ───\n`);

    function progress({ stage }) {
      process.stdout.write(`\r  ${STAGES[stage]}   `);
    }

    try {
      const result = await speedtest({
        ...cliConfig,
        onProgress: progress,
        signal: controller.signal,
        saveHistory: true,
      });

      process.stdout.write('\r' + ' '.repeat(40) + '\r');

      const { download, upload, latency } = result;
      console.log(`  📥 Download : ${download} Mbps`);
      console.log(`  📤 Upload   : ${upload} Mbps`);
      console.log(`  🏓 Latency  : ${latency.avg}ms  (min ${latency.min}ms / max ${latency.max}ms / jitter ${latency.jitter}ms)`);

      if (result.quality) console.log(formatQuality(result.quality));

      if (result._uploadNote) {
        console.log(`  ℹ️  ${result._uploadNote}`);
      }

      if (flags.alertBelow !== null && download < flags.alertBelow) {
        console.log(`\n  ⚠️  ALERT: Download ${download} Mbps is below threshold of ${flags.alertBelow} Mbps!\n`);
      }

      // Show mini running summary every 5 runs
      if (runCount % 5 === 0) {
        const history = loadHistory(historyPath);
        if (history.length >= 5) {
          const { recent, excluded, trends } = watchHistorySummary(history);
          // A malformed or externally replaced history file must not turn a
          // completed measurement into a watch error.
          if (!trends) {
            console.log('  No complete comparable history measurements.');
            return result;
          }
          const qualityBearing = isQualityHistory(recent.at(-1));
          const avgDown = (qualityBearing ? meanHistoryValues(recent.map(e => e.download)) : recent.reduce((s, e) => s + e.download, 0) / recent.length).toFixed(1);
          const avgUp   = (qualityBearing ? meanHistoryValues(recent.map(e => e.upload)) : recent.reduce((s, e) => s + e.upload, 0) / recent.length).toFixed(1);
          const avgLat  = Math.round(qualityBearing ? meanHistoryValues(recent.map(e => e.latency.avg)) : recent.reduce((s, e) => s + e.latency.avg, 0) / recent.length);
          if (history.some(e => e?.methodology?.mode === 'adaptive' || isQualityHistory(e))) {
            const latest = recent.at(-1);
            const label = isQualityHistory(latest) ? (trends.quality ? 'adaptive + quality' : 'quality (unrecognized metadata)') : (latest.methodology?.mode ?? 'fixed');
            console.log('  Cohort: ' + label + ' | Excluded: ' + excluded);
          }
          console.log(`\n  📊 Last ${recent.length} runs avg: ↓ ${avgDown} Mbps  ↑ ${avgUp} Mbps  ◉ ${avgLat}ms`);
          console.log(`     Trends: ↓ ${TREND_ICON[trends.download.trend]}  ↑ ${TREND_ICON[trends.upload.trend]}  ◉ ${TREND_ICON[trends.latency.trend]}\n`);
          if (trends.quality) console.log(formatQualityTrends(trends.quality, trends.count));
        }
      } else {
        console.log();
      }

      return result;
    } catch (err) {
      if (controller.signal.aborted) return null;
      process.stdout.write('\n');
      console.error(`  ❌ Error: ${err.message}\n`);
      return null;
    }
  };

  // Cancel both active measurements and the interval wait on shutdown.
  function stop() { controller.abort(); }
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    while (!controller.signal.aborted) {
      const start = Date.now();
      await runOnce();
      if (controller.signal.aborted) break;
      const wait = Math.max(0, interval * 1000 - (Date.now() - start));
      if (wait > 0) {
        process.stdout.write(`  ⏱  Next run in ${Math.round(wait / 1000)}s... (Ctrl+C to stop)\n\n`);
        await new Promise(resolve => {
          function done() {
            clearTimeout(timer);
            controller.signal.removeEventListener('abort', done);
            resolve();
          }
          const timer = setTimeout(done, wait);
          controller.signal.addEventListener('abort', done, { once: true });
          if (controller.signal.aborted) done();
        });
      }
    }
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
  console.log(`\n\n  👋 Watch mode stopped after ${runCount} run${runCount !== 1 ? 's' : ''}. History saved.\n`);

} else {

// --- Run speed test ---
const STAGES = {
  latency:  '🏓 Measuring latency...',
  download: '📥 Testing download...',
  upload:   '📤 Testing upload...',
};

const PROVIDER_LABELS = {
  cloudflare: 'Cloudflare',
  fast:       'fast.com (Netflix)',
};

const providerName = cliConfig.provider.toLowerCase();
console.log(`\n  netblip — internet speed test  [${PROVIDER_LABELS[providerName] ?? providerName}]\n`);

function progress({ stage }) {
  process.stdout.write(`\r  ${STAGES[stage]}   `);
}

try {
  const result = await speedtest({
    ...cliConfig,
    ...(flags.save ? { saveHistory: true } : {}),
    onProgress: progress,
  });

  process.stdout.write('\r' + ' '.repeat(40) + '\r');

  const { download, upload, latency } = result;
  if (download !== undefined) console.log(`  📥 Download : ${download} Mbps`);
  if (upload !== undefined) console.log(`  📤 Upload   : ${upload} Mbps`);
  if (latency !== undefined) console.log(`  🏓 Latency  : ${latency.avg}ms  (min ${latency.min}ms / max ${latency.max}ms / jitter ${latency.jitter}ms)`);

  if (result.quality) console.log(formatQuality(result.quality));

  if (result._uploadNote) {
    console.log(`\n  ℹ️  ${result._uploadNote}`);
  }

  if (flags.save || cliConfig.saveHistory) {
    console.log(`\n  💾 Saved to ${historyPath}`);
  }

  console.log();
} catch (err) {
  process.stdout.write('\n');
  console.error(`  ❌ Error: ${err.message}`);
  process.exit(1);
}

}
