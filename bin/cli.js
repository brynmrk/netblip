#!/usr/bin/env node
import { speedtest } from '../src/index.js';

const STAGES = {
  latency:  '🏓 Measuring latency...',
  download: '📥 Testing download...',
  upload:   '📤 Testing upload...',
};

console.log('\n  netblip — internet speed test\n');

let currentLine = '';
function progress({ stage }) {
  process.stdout.write(`\r  ${STAGES[stage]}   `);
  currentLine = stage;
}

try {
  const result = await speedtest({ onProgress: progress });

  // Clear the progress line
  process.stdout.write('\r' + ' '.repeat(40) + '\r');

  const { download, upload, latency } = result;

  console.log(`  📥 Download : ${download} Mbps`);
  console.log(`  📤 Upload   : ${upload} Mbps`);
  console.log(`  🏓 Latency  : ${latency.avg}ms  (min ${latency.min}ms / max ${latency.max}ms / jitter ${latency.jitter}ms)`);
  console.log();
} catch (err) {
  process.stdout.write('\n');
  console.error(`  ❌ Error: ${err.message}`);
  process.exit(1);
}
