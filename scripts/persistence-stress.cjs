// Run the existing test unmodified; preserve per-iteration output and FS errors.
const { spawnSync } = require('node:child_process');
const { mkdirSync, writeFileSync, appendFileSync } = require('node:fs');
const { resolve, join } = require('node:path');
const os = require('node:os');
const [checkout, output, label, countArg = '50'] = process.argv.slice(2);
const count = Number(countArg);
if (!checkout || !output || !label || !Number.isInteger(count) || count < 1 || count > 50) throw new Error('usage: node persistence-stress.cjs CHECKOUT OUTPUT LABEL [1..50]');
const root = resolve(checkout);
const dir = resolve(output, label);
mkdirSync(dir, { recursive: true });
const hook = resolve(__dirname, 'persistence-diagnostic-hook.cjs');
const sha = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' });
if (sha.status !== 0) throw new Error('cannot determine checkout SHA');
const metadata = { label, sha: sha.stdout.trim(), node: process.version, platform: process.platform, arch: process.arch, osRelease: os.release(), osVersion: os.version(), imageOS: process.env.ImageOS, imageVersion: process.env.ImageVersion, iterations: count };
writeFileSync(join(dir, 'environment.json'), JSON.stringify(metadata, null, 2) + '\n');
let failures = 0;
for (let iteration = 1; iteration <= count; iteration++) {
  const env = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --require=${JSON.stringify(hook)}`, NETBLIP_DIAGNOSTIC_DIR: dir, NETBLIP_DIAGNOSTIC_ITERATION: String(iteration) };
  const start = Date.now();
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-name-pattern=successful subprocess writers preserve all acknowledged entries', 'tests/persistence.test.js'], { cwd: root, env, encoding: 'utf8', timeout: 30000, maxBuffer: 10 * 1024 * 1024 });
  const passed = result.status === 0 && /# pass 1(?:\r?\n|$)/.test(result.stdout || '');
  const event = { iteration, passed, status: result.status, signal: result.signal, error: result.error && { code: result.error.code, message: result.error.message }, elapsedMs: Date.now() - start };
  if (!passed) failures++;
  appendFileSync(join(dir, 'iterations.jsonl'), JSON.stringify(event) + '\n');
  writeFileSync(join(dir, `iteration-${iteration}.log`), `stdout:\n${result.stdout || ''}\nstderr:\n${result.stderr || ''}`);
  console.log(JSON.stringify(event));
}
console.log(JSON.stringify({ type: 'summary', label, sha: metadata.sha, iterations: count, failures }));
if (failures) process.exitCode = 1;
