import { describe, it, beforeEach, afterEach } from 'node:test';
import { expect, each, fn, spyOn, clearMocks, restoreMocks, restoreGlobals } from './fixtures/native-helpers.js';
import { spawn, spawnSync } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';
import { dirname, join } from 'path';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoDir = dirname(testDir);
const cliPath = join(repoDir, 'bin', 'cli.js');
const networkFixture = join(testDir, 'fixtures', 'mock-network.js');

function runCli(args = [], env = {}) {
  return new Promise((resolve, reject) => {
    const outputDir = mkdtempSync(join(tmpdir(), 'netblip-cli-test-'));
    const stdoutPath = join(outputDir, 'stdout.txt');
    const stderrPath = join(outputDir, 'stderr.txt');
    const isolatedConfigPath = join(outputDir, 'netblip.config.json');
    writeFileSync(isolatedConfigPath, '{}');
    const stdoutFd = openSync(stdoutPath, 'w');
    const stderrFd = openSync(stderrPath, 'w');
    const cleanEnv = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !name.startsWith('NETBLIP_'))
    );
    const child = spawn(
      process.execPath,
      ['--import', pathToFileURL(networkFixture).href, cliPath, ...args],
      {
        cwd: repoDir,
        env: {
          ...cleanEnv,
          NETBLIP_CONFIG: isolatedConfigPath,
          NETBLIP_TEST_ISOLATE_HOME_STATE: '1',
          ...env,
          HOME: outputDir,
          USERPROFILE: outputDir,
        },
        stdio: ['ignore', stdoutFd, stderrFd],
      }
    );
    const guard = setTimeout(() => child.kill('SIGKILL'), 3000);

    child.on('error', reject);
    child.on('close', (code, signal) => {
      clearTimeout(guard);
      closeSync(stdoutFd);
      closeSync(stderrFd);
      const stdout = readFileSync(stdoutPath, 'utf8');
      const stderr = readFileSync(stderrPath, 'utf8');
      rmSync(outputDir, { recursive: true, force: true });
      resolve({ code, signal, stdout, stderr });
    });
  });
}

describe('netblip CLI', () => {
  it('can be invoked on the current platform and preserves the POSIX executable bit', () => {
    const isWindows = process.platform === 'win32';
    if (!isWindows) expect(statSync(cliPath).mode & 0o111).not.toBe(0);

    const configDir = mkdtempSync(join(tmpdir(), 'netblip-executable-test-'));
    const configPath = join(configDir, 'netblip.config.json');
    writeFileSync(configPath, '{}');

    try {
      const result = spawnSync(isWindows ? process.execPath : cliPath, isWindows ? [cliPath, '--help'] : ['--help'], {
        cwd: repoDir,
        encoding: 'utf8',
        timeout: 3000,
        env: { ...process.env, NETBLIP_CONFIG: configPath },
      });

      expect(result.error).toBeUndefined();
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('netblip — internet speed test');
    } finally {
      rmSync(configDir, { recursive: true, force: true });
    }
  });

  it('labels the provider selected through environment configuration', async () => {
    const result = await runCli([], {
      NETBLIP_PROVIDER: 'fast',
      NETBLIP_LATENCY_SAMPLES: '1',
      NETBLIP_UPLOAD_SIZE_MB: '0.0001',
      NETBLIP_SAVE_HISTORY: '0',
    });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('[fast.com (Netflix)]');
  });

  it('does not modify caller home cache during mocked Fast discovery', async () => {
    const home = mkdtempSync(join(tmpdir(), 'netblip-caller-home-'));
    try {
      mkdirSync(join(home, '.netblip'));
      const cache = join(home, '.netblip', 'fast-token-cache.json');
      const original = JSON.stringify({ token: 'originalToken', savedAt: 1 });
      writeFileSync(cache, original);
      const result = await runCli([], {
        HOME: home, USERPROFILE: home, NETBLIP_PROVIDER: 'fast',
        NETBLIP_LATENCY_SAMPLES: '1', NETBLIP_UPLOAD_SIZE_MB: '0.0001',
      });
      expect(result.code).toBe(0);
      expect(readFileSync(cache, 'utf8')).toBe(original);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('honors NETBLIP_SAVE_HISTORY without --save', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'netblip-config-save-'));
    const historyPath = join(dir, 'history.json');

    try {
      const result = await runCli([], {
        NETBLIP_SAVE_HISTORY: '1',
        NETBLIP_HISTORY_FILE: historyPath,
        NETBLIP_LATENCY_SAMPLES: '1',
        NETBLIP_UPLOAD_SIZE_MB: '0.0001',
      });

      expect(result.code).toBe(0);
      expect(result.stdout).toContain(`Saved to ${historyPath}`);
      expect(JSON.parse(readFileSync(historyPath, 'utf8'))).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('honors file-configured saveHistory and historyFile without --save', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'netblip-file-save-'));
    const configPath = join(dir, 'netblip.config.json');
    const historyPath = join(dir, 'saved.json');
    writeFileSync(configPath, JSON.stringify({
      saveHistory: true, historyFile: historyPath, latencySamples: 1, uploadSizeMB: 0.0001,
    }));

    try {
      const result = await runCli([], { NETBLIP_CONFIG: configPath });
      expect(result.code).toBe(0);
      expect(result.stdout).toContain(`Saved to ${historyPath}`);
      expect(JSON.parse(readFileSync(historyPath, 'utf8'))).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads and clears history using the configured file path', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'netblip-history-path-'));
    const configPath = join(dir, 'netblip.config.json');
    const historyPath = join(dir, 'history.json');
    writeFileSync(configPath, JSON.stringify({ historyFile: historyPath }));
    writeFileSync(historyPath, JSON.stringify([{
      timestamp: '2026-12-01T00:00:00.000Z',
      download: 100, upload: 50, latency: { avg: 10, min: 8, max: 12, jitter: 1 },
      unit: 'Mbps', provider: 'cloudflare',
    }]));

    try {
      const env = { NETBLIP_CONFIG: configPath };
      const history = await runCli(['--history'], env);
      expect(history.code).toBe(0);
      expect(history.stdout).toContain('history & trends (1 runs)');

      const cleared = await runCli(['--clear'], env);
      expect(cleared.code).toBe(0);
      expect(cleared.stdout).toContain(historyPath);
      expect(JSON.parse(readFileSync(historyPath, 'utf8'))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('clears an absent history path without creating a file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'netblip-empty-history-'));
    const configPath = join(dir, 'netblip.config.json');
    const historyPath = join(dir, 'missing', 'history.json');
    writeFileSync(configPath, JSON.stringify({ historyFile: historyPath }));

    try {
      const result = await runCli(['--clear'], { NETBLIP_CONFIG: configPath });
      expect(result.code).toBe(0);
      expect(result.stdout).toContain('History cleared');
      expect(() => readFileSync(historyPath, 'utf8')).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  each([
    ['latency', '🏓 Latency', ['📥 Download', '📤 Upload']],
    ['download', '📥 Download', ['🏓 Latency', '📤 Upload']],
    ['upload', '📤 Upload', ['📥 Download', '🏓 Latency']],
  ])('only prints the %s measurement', async (stage, expected, hidden) => {
    const result = await runCli(['--only', stage], {
      NETBLIP_LATENCY_SAMPLES: '1',
      NETBLIP_UPLOAD_SIZE_MB: '0.0001',
      NETBLIP_SAVE_HISTORY: '0',
    });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain(expected);
    for (const label of hidden) {
      expect(result.stdout).not.toContain(label);
    }
  });

  it('allows multiple stages without running the unselected metric', async () => {
    const result = await runCli(['--only', 'latency,download'], {
      NETBLIP_LATENCY_SAMPLES: '1',
      NETBLIP_UPLOAD_SIZE_MB: '0.0001',
    });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('🏓 Latency');
    expect(result.stdout).toContain('📥 Download');
    expect(result.stdout).not.toContain('📤 Upload');
  });

  it('works without global crypto for upload-only measurements', async () => {
    const result = await runCli(['--only', 'upload'], {
      NETBLIP_TEST_NO_GLOBAL_CRYPTO: '1',
      NETBLIP_UPLOAD_SIZE_MB: '0.0001',
    });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('📤 Upload');
    expect(result.stderr).not.toContain('crypto is not defined');
  });

  it('rejects malformed --only values and incompatible history/watch modes', async () => {
    const cases = [
      { args: ['--only'], error: 'Invalid configuration' },
      { args: ['--only', 'latency,latency'], error: 'Invalid configuration' },
      { args: ['--only', 'download', '--save'], error: 'Saving history requires all' },
      { args: ['--only', 'download', '--watch'], error: 'cannot be combined with --watch' },
    ];
    for (const { args, error } of cases) {
      const result = await runCli(args, { NETBLIP_LATENCY_SAMPLES: '1' });
      expect(result.code).not.toBe(0);
      expect(result.stderr).toContain(error);
    }
  });

  it('uses the configured history file for watch summaries', async () => {
    const configDir = mkdtempSync(join(tmpdir(), 'netblip-watch-test-'));
    const configPath = join(configDir, 'netblip.config.json');
    const historyPath = join(configDir, 'history.json');
    writeFileSync(configPath, JSON.stringify({
      provider: 'cloudflare',
      latencySamples: 1,
      uploadSizeMB: 0.0001,
      historyFile: historyPath,
    }));

    try {
      const result = await runCli(['--watch', '10'], {
        NETBLIP_CONFIG: configPath,
        NETBLIP_PROVIDER: 'cloudflare',
        NETBLIP_HISTORY_FILE: '',
        NETBLIP_TEST_FAST_TIMERS: '1',
        NETBLIP_TEST_HIDE_DEFAULT_HISTORY: '1',
        NETBLIP_TEST_STOP_AFTER_UPLOADS: '5',
      });

      expect(result.code).toBe(0);
      expect(result.stdout).toContain('Last 5 runs avg');
    } finally {
      rmSync(configDir, { recursive: true, force: true });
    }
  });
});
