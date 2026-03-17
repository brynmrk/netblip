#!/usr/bin/env node
import { speedtest, loadHistory, computeTrends } from '../src/index.js';
import { getHistoryPath } from '../src/history.js';

const args = process.argv.slice(2);
const flags = {
  save:    args.includes('--save'),
  history: args.includes('--history') || args.includes('--trends'),
  clear:   args.includes('--clear'),
  help:    args.includes('--help') || args.includes('-h'),
};

if (flags.help) {
  console.log(`
  netblip — internet speed test

  Usage:
    npx netblip              Run a speed test (results not saved)
    npx netblip --save       Run and save result to history
    npx netblip --history    Show historical results and trends
    npx netblip --clear      Clear saved history
    npx netblip --help       Show this help

  Config:
    netblip.config.json (project) or ~/.netbliprc (global)
    See netblip.config.example.json for all options.

  Env vars:
    NETBLIP_SAVE_HISTORY=1   Always save results
    NETBLIP_HISTORY_FILE     Custom history file path
`);
  process.exit(0);
}

// --- Show history/trends ---
if (flags.history) {
  const histPath = getHistoryPath(null);
  const history = loadHistory(histPath);

  if (history.length === 0) {
    console.log('\n  No history yet. Run with --save to start tracking.\n');
    process.exit(0);
  }

  const trends = computeTrends(history);
  const TREND_ICON = { improving: '📈', declining: '📉', stable: '➡️ ' };

  console.log(`\n  netblip — history & trends (${trends.count} runs)\n`);
  console.log(`  Period : ${trends.oldest.slice(0, 10)} → ${trends.newest.slice(0, 10)}`);
  console.log();
  console.log(`  📥 Download  avg ${trends.download.avg} Mbps  (min ${trends.download.min} / max ${trends.download.max})  ${TREND_ICON[trends.download.trend]} ${trends.download.trend}`);
  console.log(`  📤 Upload    avg ${trends.upload.avg} Mbps  (min ${trends.upload.min} / max ${trends.upload.max})  ${TREND_ICON[trends.upload.trend]} ${trends.upload.trend}`);
  console.log(`  🏓 Latency   avg ${trends.latency.avg}ms  (min ${trends.latency.min}ms / max ${trends.latency.max}ms)  ${TREND_ICON[trends.latency.trend]} ${trends.latency.trend}`);
  console.log();

  // Last 5 entries
  const recent = history.slice(-5);
  console.log('  Recent runs:');
  for (const e of recent) {
    console.log(`    ${e.timestamp.slice(0, 16).replace('T', ' ')}  ↓ ${e.download} Mbps  ↑ ${e.upload} Mbps  ◉ ${e.latency.avg}ms`);
  }
  console.log();
  process.exit(0);
}

// --- Clear history ---
if (flags.clear) {
  const { writeFileSync } = await import('fs');
  const histPath = getHistoryPath(null);
  writeFileSync(histPath, '[]', 'utf8');
  console.log(`\n  ✅ History cleared: ${histPath}\n`);
  process.exit(0);
}

// --- Run speed test ---
const STAGES = {
  latency:  '🏓 Measuring latency...',
  download: '📥 Testing download...',
  upload:   '📤 Testing upload...',
};

console.log('\n  netblip — internet speed test\n');

function progress({ stage }) {
  process.stdout.write(`\r  ${STAGES[stage]}   `);
}

try {
  const result = await speedtest({
    onProgress: progress,
    saveHistory: flags.save,
  });

  process.stdout.write('\r' + ' '.repeat(40) + '\r');

  const { download, upload, latency } = result;
  console.log(`  📥 Download : ${download} Mbps`);
  console.log(`  📤 Upload   : ${upload} Mbps`);
  console.log(`  🏓 Latency  : ${latency.avg}ms  (min ${latency.min}ms / max ${latency.max}ms / jitter ${latency.jitter}ms)`);

  if (flags.save) {
    const histPath = getHistoryPath(null);
    console.log(`\n  💾 Saved to ${histPath}`);
  }

  console.log();
} catch (err) {
  process.stdout.write('\n');
  console.error(`  ❌ Error: ${err.message}`);
  process.exit(1);
}
