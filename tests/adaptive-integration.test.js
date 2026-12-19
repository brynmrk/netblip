import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveConfig } from '../src/config.js'
import { speedtest, computeTrends } from '../src/index.js'
import { selectHistoryCohort } from '../src/history.js'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

test('adaptive configuration defaults to fixed and merges partial settings', () => {
	const config = resolveConfig({ adaptive: { durationMs: 300 } })
	assert.equal(config.measurementMode, 'fixed')
	assert.equal(config.adaptive.durationMs, 300)
	assert.equal(config.adaptive.maxUploadBytes, 20971520)
})

test('adaptive configuration rejects unknown keys and invalid limits', () => {
	for (const adaptive of [null, [], { typo: 1 }, { durationMs: 249 }, { warmupDurationMs: -1 }, { maxUploadBytes: 0 }]) {
		assert.throws(() => resolveConfig({ adaptive }))
	}
	assert.throws(() => resolveConfig({ measurementMode: 'unknown' }))
	assert.throws(() => resolveConfig({ measurementMode: 'adaptive', adaptive: { durationMs: 250, warmupDurationMs: 100 }, downloadTimeoutMs: 350 }))
})

test('public adaptive download preserves explicit URL and result shape', async () => {
	let requested
	const server = createServer((req, res) => { requested = req.url; res.end(Buffer.alloc(1024)) })
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	try {
		const result = await speedtest({ measurementMode: 'adaptive', stages: ['download'],
			downloadUrl: 'http://127.0.0.1:' + server.address().port + '/signed?token=fixture',
			adaptive: { maxDownloadBytes: 1024, durationMs: 1000 },
		})
		assert.deepEqual(Object.keys(result).sort(), ['download', 'provider', 'unit'])
		assert.ok(result.download >= 0)
		assert.equal(requested, '/signed?token=fixture')
	} finally {
		server.closeAllConnections?.()
		await new Promise(resolve => server.close(resolve))
	}
})

const methodology = { mode: 'adaptive', version: 1, provider: 'cloudflare', durationMs: 5000,
	warmupDurationMs: 0, maxDownloadBytes: 52428800, maxUploadBytes: 20971520,
	maxUploadProbeBytes: 8388608, latencySamples: 5,
	endpoints: { latency: 'cloudflare', download: 'cloudflare', upload: 'cloudflare' } }
function entry(download, metadata) {
	return { download, upload: 10, latency: { avg: 20 }, timestamp: '2026-01-01', ...(metadata ? { methodology: metadata } : {}) }
}

test('trends select latest adaptive methodology cohort', () => {
	const entries = [entry(100), entry(10, methodology), entry(99, { ...methodology, durationMs: 300 }), entry(20, methodology)]
	assert.equal(computeTrends(entries).count, 2)
	assert.equal(computeTrends(entries).download.avg, 15)
	assert.equal(computeTrends([...entries, entry(50)]).download.avg, 75)
})

test('custom adaptive endpoints never aggregate across runs', () => {
	const custom = { ...methodology, endpoints: { ...methodology.endpoints, download: 'custom' } }
	const entries = [entry(10, custom), entry(20, custom)]
	assert.deepEqual(selectHistoryCohort(entries), [entries[1]])
	assert.equal(computeTrends(entries).count, 1)
})

test('adaptive file environment and runtime fields merge independently', () => {
	const dir = mkdtempSync(join(tmpdir(), 'netblip-adaptive-'))
	const file = join(dir, 'config.json')
	const env = { ...process.env }
	try {
		writeFileSync(file, JSON.stringify({ measurementMode: 'adaptive', adaptive: { durationMs: 400, maxDownloadBytes: 1234, maxUploadBytes: 2345 } }))
		process.env.NETBLIP_CONFIG = file
		process.env.NETBLIP_ADAPTIVE_DURATION_MS = '500'
		process.env.NETBLIP_ADAPTIVE_MAX_UPLOAD_BYTES = '3456'
		const config = resolveConfig({ adaptive: { durationMs: 600 } })
		assert.equal(config.measurementMode, 'adaptive')
		assert.equal(config.adaptive.durationMs, 600)
		assert.equal(config.adaptive.maxDownloadBytes, 1234)
		assert.equal(config.adaptive.maxUploadBytes, 3456)
		assert.equal(resolveConfig({ measurementMode: 'fixed' }).measurementMode, 'fixed')
	} finally {
		for (const key of ['NETBLIP_CONFIG', 'NETBLIP_ADAPTIVE_DURATION_MS', 'NETBLIP_ADAPTIVE_MAX_UPLOAD_BYTES']) {
			if (env[key] === undefined) delete process.env[key]
			else process.env[key] = env[key]
		}
		rmSync(dir, { recursive: true, force: true })
	}
})

test('adaptive rejects URL credentials before provider discovery', async () => {
	await assert.rejects(speedtest({ measurementMode: 'adaptive', provider: 'fast', uploadUrl: 'https://user:secret@example.invalid' }), /HTTP/)
})

test('CLI rejects missing duplicate and malformed adaptive flags', () => {
	for (const args of [['--duration-ms'], ['--duration-ms', '250', '--duration-ms', '300'], ['--duration-ms', '0x100'], ['--adaptive', '--measurement-mode', 'fixed'], ['--measurement-mode']]) {
		const result = spawnSync(process.execPath, [fileURLToPath(new URL('../bin/cli.js', import.meta.url)), ...args], { encoding: 'utf8', timeout: 5000 })
		assert.equal(result.status, 1, result.stderr)
		assert.match(result.stderr, /Invalid configuration/)
	}
})

test('incomplete adaptive methodology is isolated from other runs', () => {
	const incomplete = { ...methodology, durationMs: undefined }
	const entries = [entry(10, incomplete), entry(20, incomplete)]
	assert.deepEqual(selectHistoryCohort(entries), [entries[1]])
})

test('public adaptive upload and persisted metadata exclude endpoint secrets', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'netblip-history-'))
	const file = join(dir, 'history.json')
	let uploaded = 0
	const server = createServer((req, res) => {
		if (req.method === 'POST') {
			req.on('data', chunk => { uploaded += chunk.length })
			req.on('end', () => res.end('ok'))
		} else res.end(Buffer.alloc(1024))
	})
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const url = 'http://127.0.0.1:' + server.address().port + '/signed?token=secret-fixture'
	try {
		const result = await speedtest({ measurementMode: 'adaptive', latencyUrl: url, downloadUrl: url, uploadUrl: url,
			latencySamples: 1, saveHistory: true, historyFile: file,
			adaptive: { durationMs: 1000, maxDownloadBytes: 1024, maxUploadBytes: 1024 },
		})
		assert.equal(uploaded, 1024)
		assert.equal(Object.hasOwn(result, 'methodology'), false)
		const raw = readFileSync(file, 'utf8')
		assert.equal(raw.includes('secret-fixture'), false)
		assert.equal(raw.includes(url), false)
		const [saved] = JSON.parse(raw)
		assert.deepEqual(saved.methodology.endpoints, { latency: 'custom', download: 'custom', upload: 'custom' })
		assert.equal(saved.methodology.maxUploadProbeBytes, 1024)
	} finally {
		server.closeAllConnections?.()
		await new Promise(resolve => server.close(resolve))
		rmSync(dir, { recursive: true, force: true })
	}
})
