import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'
import { once, getEventListeners } from 'node:events'
import { resolveConfig, QUALITY_DEFAULTS } from '../src/config.js'
import { speedtest } from '../src/index.js'
import * as api from '../src/index.js'
import { selectHistoryCohort } from '../src/history.js'
import { formatQuality } from '../src/quality-output.js'

const exec = promisify(execFile)
const cliPath = fileURLToPath(new URL('../bin/cli.js', import.meta.url))
let dir
let oldEnv
let oldFetch
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'netblip-quality-'))
	oldEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('NETBLIP_')))
	for (const key of Object.keys(oldEnv)) delete process.env[key]
	process.env.NETBLIP_CONFIG = join(dir, 'config.json')
	writeFileSync(process.env.NETBLIP_CONFIG, '{}')
	oldFetch = globalThis.fetch
})
afterEach(() => {
	globalThis.fetch = oldFetch
	for (const key of Object.keys(process.env).filter(key => key.startsWith('NETBLIP_'))) delete process.env[key]
	Object.assign(process.env, oldEnv)
	rmSync(dir, { recursive: true, force: true })
})
function file(config) {
	writeFileSync(process.env.NETBLIP_CONFIG, JSON.stringify(config))
}
const enabled = { measurementMode: 'adaptive', connectionQuality: { enabled: true } }
const probeUrl = 'https://example.invalid/ping?token=private'
const downloadUrl = 'https://example.invalid/download?token=private'
function mock() {
	const calls = []
	globalThis.fetch = async (url, options) => {
		calls.push({ url: String(url), options })
		if (url === probeUrl) return new Response(null, { status: 200 })
		if (url === downloadUrl) return new Response(new Uint8Array(16), { status: 200 })
		throw new Error('Unexpected network request')
	}
	return calls
}

test('quality defaults are disabled and numeric settings do not enable or switch mode', () => {
	assert.deepEqual(resolveConfig().connectionQuality, QUALITY_DEFAULTS)
	const config = resolveConfig({ connectionQuality: { sampleIntervalMs: 100 } })
	assert.equal(config.measurementMode, 'fixed')
	assert.equal(config.connectionQuality.enabled, false)
	assert.equal(config.connectionQuality.sampleIntervalMs, 100)
})

test('quality config merges individual file, environment and runtime fields', () => {
	file({ measurementMode: 'adaptive', connectionQuality: { enabled: true, sampleIntervalMs: 300, probeTimeoutMs: 600 } })
	process.env.NETBLIP_QUALITY_INTERVAL_MS = '400'
	process.env.NETBLIP_QUALITY_MAX_PROBES = '12'
	assert.deepEqual(resolveConfig({ connectionQuality: { probeTimeoutMs: 900 } }).connectionQuality,
		{ enabled: true, sampleIntervalMs: 400, probeTimeoutMs: 900, maxProbesPerStage: 12 })
})

test('explicit disabled runtime override permits fixed even if file enables quality', () => {
	file({ connectionQuality: { enabled: true } })
	assert.equal(resolveConfig({ connectionQuality: { enabled: false } }).connectionQuality.enabled, false)
})

test('quality rejects invalid plain object, unknown keys, booleans and numeric bounds even disabled', () => {
	for (const value of [null, [], false, 'enabled', new Date(), { enabled: 'true' }, { enabled: 1 },
		{ sampleIntervalMs: 99 }, { sampleIntervalMs: 5001 }, { probeTimeoutMs: 99 },
		{ probeTimeoutMs: 5001 }, { maxProbesPerStage: 0 }, { maxProbesPerStage: 65 },
		{ maxProbesPerStage: 1.5 }, { maxProbesPerStage: NaN }, { maxProbesPerStage: Infinity },
		{ sampleIntervalMs: '250' }, { enabled: undefined }, { unknown: true }, { [Symbol('invalid')]: true }]) {
		assert.throws(() => resolveConfig({ connectionQuality: value }), /connectionQuality/)
	}
})

test('invalid lower quality layer cannot be hidden by a valid upper layer', () => {
	file({ connectionQuality: { sampleIntervalMs: 99 } })
	assert.throws(() => resolveConfig({ connectionQuality: { sampleIntervalMs: 250 } }), /sampleIntervalMs/)
	file({})
	process.env.NETBLIP_QUALITY_ENABLED = 'yes'
	assert.throws(() => resolveConfig({ connectionQuality: { enabled: false } }), /enabled/)
})

test('quality environment accepts exact booleans and decimal integer limits only', () => {
	for (const [value, expected] of [['0', false], ['false', false], ['1', true], ['true', true]]) {
		process.env.NETBLIP_QUALITY_ENABLED = value
		assert.equal(resolveConfig({ measurementMode: 'adaptive' }).connectionQuality.enabled, expected)
	}
	for (const value of ['', 'TRUE', ' true', 'yes', '2']) {
		process.env.NETBLIP_QUALITY_ENABLED = value
		assert.throws(() => resolveConfig({ measurementMode: 'adaptive' }), /enabled/)
	}
	delete process.env.NETBLIP_QUALITY_ENABLED
	for (const value of ['', '1e2', '100.0', '0x100', '+100', '100 ', '100\n']) {
		process.env.NETBLIP_QUALITY_INTERVAL_MS = value
		assert.throws(() => resolveConfig(), /sampleIntervalMs/)
	}
	process.env.NETBLIP_QUALITY_INTERVAL_MS = '100'
	process.env.NETBLIP_QUALITY_PROBE_TIMEOUT_MS = '5000'
	process.env.NETBLIP_QUALITY_MAX_PROBES = '64'
	assert.deepEqual(resolveConfig().connectionQuality, { enabled: false, sampleIntervalMs: 100, probeTimeoutMs: 5000, maxProbesPerStage: 64 })
})

test('fixed quality combination rejects before discovery for partial stages', async () => {
	let calls = 0
	globalThis.fetch = async () => { calls++; throw new Error('network') }
	await assert.rejects(speedtest({ provider: 'fast', stages: ['latency'], connectionQuality: { enabled: true } }), /requires adaptive/)
	assert.equal(calls, 0)
})

test('enabled idle-only shares raw observations with legacy latency and exact progress', async () => {
	const calls = mock()
	const progress = []
	const result = await speedtest({ ...enabled, latencyUrl: probeUrl, latencySamples: 3, stages: ['latency'],
		onProgress: event => progress.push(event) })
	assert.deepEqual(Object.keys(result).sort(), ['latency', 'provider', 'quality', 'unit'])
	assert.deepEqual(Object.keys(result.latency).sort(), ['avg', 'jitter', 'max', 'min'])
	assert.deepEqual(progress, [{ stage: 'latency', provider: 'cloudflare' }])
	assert.equal(calls.length, 3)
	assert.ok(calls.every(call => call.url === probeUrl && call.options.method === 'HEAD' && call.options.redirect === 'error'))
	assert.equal(result.quality.idle.status, 'ok')
	assert.equal(result.quality.idle.attempted, 3)
	assert.equal(result.quality.probeEndpoint, 'custom')
	assert.ok(!JSON.stringify(result.quality).includes('private'))
	assert.deepEqual(Object.keys(api).sort(), ['computeTrends', 'default', 'loadHistory', 'speedtest'])
})

test('quality-disabled fixed and adaptive latency retain legacy request options and result shape', async () => {
	for (const measurementMode of ['fixed', 'adaptive']) {
		const calls = mock()
		const progress = []
		const result = await speedtest({ measurementMode, connectionQuality: { enabled: false, maxProbesPerStage: 1 },
			latencyUrl: probeUrl, stages: ['latency'], latencySamples: 2, onProgress: event => progress.push(event) })
		assert.deepEqual(Object.keys(result).sort(), ['latency', 'provider', 'unit'])
		assert.equal(calls.length, 2)
		assert.ok(calls.every(call => call.options.redirect === undefined))
		assert.deepEqual(progress, [{ stage: 'latency', provider: 'cloudflare' }])
	}
})

test('download-only byte exhaustion does not insert idle or dispatch extra probes', async () => {
	const calls = mock()
	const result = await speedtest({ ...enabled, latencyUrl: probeUrl, downloadUrl, stages: ['download'],
		adaptive: { durationMs: 1000, maxDownloadBytes: 16 } })
	assert.deepEqual(Object.keys(result).sort(), ['download', 'provider', 'quality', 'unit'])
	assert.equal(result.quality.download.attempted, 0)
	assert.equal(result.quality.download.status, 'insufficient')
	assert.equal(result.quality.download.deltaStatus, 'no-idle')
	assert.equal(result.quality.download.latencyIncreaseMs, null)
	assert.deepEqual(calls.map(call => call.url), [downloadUrl])
})

test('reordered partial stages never use subsequent idle as baseline', async () => {
	const calls = mock()
	const progress = []
	const result = await speedtest({ ...enabled, latencyUrl: probeUrl, downloadUrl, stages: ['download', 'latency'],
		latencySamples: 3, adaptive: { durationMs: 1000, maxDownloadBytes: 16 }, onProgress: event => progress.push(event.stage) })
	assert.deepEqual(progress, ['download', 'latency'])
	assert.deepEqual(calls.map(call => call.url), [downloadUrl, probeUrl, probeUrl, probeUrl])
	assert.equal(result.quality.download.deltaStatus, 'idle-after-load')
	assert.equal(result.quality.idle.status, 'ok')
})

test('quality idle failures preserve legacy rejection and do not save partial history', async () => {
	globalThis.fetch = async () => new Response(null, { status: 503 })
	const historyFile = join(dir, 'history.json')
	await assert.rejects(speedtest({ ...enabled, latencyUrl: probeUrl, latencySamples: 3, historyFile, saveHistory: true }), /All latency probes failed/)
	assert.throws(() => readFileSync(historyFile), { code: 'ENOENT' })
})

test('quality partial saves reject before measurement', async () => {
	const calls = mock()
	await assert.rejects(speedtest({ ...enabled, stages: ['latency'], saveHistory: true }), /requires all/)
	assert.equal(calls.length, 0)
})

test('enabled full loopback result and history use isolated sanitized v2 metadata', { timeout: 15000 }, async () => {
	const sockets = new Set()
	const server = createServer((req, res) => {
		if (req.url === '/ping?token=private') return res.end()
		if (req.url === '/download') return res.end(Buffer.alloc(32768))
		if (req.url === '/upload') { req.resume(); req.on('end', () => res.end('ok')); return }
		res.writeHead(404).end()
	})
	server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)) })
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const base = 'http://127.0.0.1:' + server.address().port
	const historyFile = join(dir, 'history.json')
	try {
		const options = { ...enabled, latencyUrl: base + '/ping?token=private', downloadUrl: base + '/download',
			uploadUrl: base + '/upload', latencySamples: 3, saveHistory: true, historyFile,
			adaptive: { durationMs: 3000, maxDownloadBytes: 32768, maxUploadBytes: 32768, maxUploadProbeBytes: 32768 } }
		await speedtest({ ...options, connectionQuality: { enabled: false } })
		const progress = []
		const result = await speedtest({ ...options, onProgress: event => progress.push(event.stage) })
		assert.deepEqual(progress, ['latency', 'download', 'upload'])
		assert.equal(result.quality.idle.status, 'ok')
		assert.equal(result.quality.download.pathRelation, 'custom-or-unknown')
		assert.equal(result.quality.upload.pathRelation, 'custom-or-unknown')
		for (const stage of ['idle', 'download', 'upload']) {
			const summary = result.quality[stage]
			assert.equal(summary.attempted, summary.successful + summary.failed + summary.discarded)
		}
		const history = JSON.parse(readFileSync(historyFile, 'utf8'))
		assert.equal(history.length, 2)
		assert.equal(history[0].methodology.version, 1)
		assert.equal(history[0].quality, undefined)
		assert.equal(history[1].methodology.version, 2)
		assert.deepEqual(history[1].quality, result.quality)
		assert.deepEqual(history[1].methodology.connectionQuality, {
			version: 1, ...QUALITY_DEFAULTS, enabled: true, minimumSuccessfulSamples: 3,
			probeMethod: 'head', probeEndpoint: 'custom',
			pathRelations: { download: 'custom-or-unknown', upload: 'custom-or-unknown' },
		})
		assert.deepEqual(selectHistoryCohort(history), [history[1]])
		assert.ok(!JSON.stringify(history[1]).includes('private'))
	} finally {
		for (const socket of sockets) socket.destroy()
		await new Promise(resolve => server.close(resolve))
	}
})

test('quality formatter exposes unavailable metrics and signed deltas with endpoint relations', () => {
	const phase = { status: 'ok', attempted: 3, successful: 3, failed: 0, discarded: 0,
		avgMs: 10, minMs: 9, maxMs: 11, p50Ms: 10, p95Ms: 11, jitterMs: 0.67 }
	const output = formatQuality({ probeMethod: 'range', probeEndpoint: 'fast', idle: phase,
		download: { ...phase, loadEndpoint: 'fast', pathRelation: 'same-provider', deltaStatus: 'ok', latencyIncreaseMs: -2 },
		upload: { status: 'unsupported', attempted: 1, successful: 0, failed: 0, discarded: 1,
			loadEndpoint: 'cloudflare', pathRelation: 'different-provider', deltaStatus: 'insufficient-loaded', latencyIncreaseMs: null } })
	assert.match(output, /one-byte range/)
	assert.match(output, /p50 10 ms \| p95 11 ms/)
	assert.match(output, /Latency increase: -2 ms/)
	assert.match(output, /unsupported \(0\/1 successful/)
	assert.match(output, /different-provider/)
	assert.match(output, /unavailable \(insufficient-loaded\)/)
	assert.doesNotMatch(output, /null|undefined|packet loss|grade/i)
})

async function runCli(args, env = {}) {
	try {
		const result = await exec(process.execPath, [cliPath, ...args], { env: { ...process.env, ...env }, timeout: 8000 })
		return { code: 0, ...result }
	} catch (error) {
		if (typeof error.code !== 'number') throw error
		return { code: error.code, stdout: error.stdout, stderr: error.stderr }
	}
}

test('CLI help documents quality flags and env variables', async () => {
	const result = await runCli(['--help'])
	assert.equal(result.code, 0)
	for (const name of ['--connection-quality', '--no-connection-quality', '--quality-interval-ms',
		'--quality-probe-timeout-ms', '--quality-max-probes', 'NETBLIP_QUALITY_ENABLED',
		'NETBLIP_QUALITY_INTERVAL_MS', 'NETBLIP_QUALITY_PROBE_TIMEOUT_MS', 'NETBLIP_QUALITY_MAX_PROBES']) assert.ok(result.stdout.includes(name), name)
})

test('CLI rejects duplicates, conflicts, malformed quality values and fixed enablement', { timeout: 30000 }, async () => {
	for (const args of [
		['--connection-quality', '--no-connection-quality'], ['--connection-quality', '--connection-quality'],
		['--no-connection-quality', '--no-connection-quality'], ['--quality-max-probes', '2', '--quality-max-probes', '3'],
		['--quality-max-probes', '1.5'], ['--quality-interval-ms'], ['--quality-probe-timeout-ms', '1e3'],
		['--quality-max-probes=3'], ['--connection-quality', '--only', 'latency'],
	]) {
		const result = await runCli(args)
		assert.equal(result.code, 1, args.join(' '))
		assert.match(result.stderr, /Invalid configuration/)
	}
})

test('CLI file and env quality settings use same enabled output and explicit disable preserves legacy output', { timeout: 20000 }, async () => {
	let requests = 0
	const sockets = new Set()
	const server = createServer((req, res) => { requests++; assert.equal(req.method, 'HEAD'); res.end() })
	server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)) })
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const latencyUrl = 'http://127.0.0.1:' + server.address().port + '/ping?token=private'
	try {
		file({ measurementMode: 'adaptive', latencyUrl, latencySamples: 3, connectionQuality: { enabled: true, sampleIntervalMs: 100 } })
		const byFile = await runCli(['--only', 'latency'])
		assert.equal(byFile.code, 0, byFile.stderr)
		assert.match(byFile.stdout, /Idle: ok \(3\/3 successful/)
		assert.doesNotMatch(byFile.stdout, /private|Download-loaded|Upload-loaded/)
		file({ latencyUrl, latencySamples: 3 })
		const byEnv = await runCli(['--adaptive', '--only', 'latency', '--quality-max-probes', '1'], { NETBLIP_QUALITY_ENABLED: '1' })
		assert.equal(byEnv.code, 0, byEnv.stderr)
		assert.match(byEnv.stdout, /Idle: ok \(3\/3 successful/)
		const disabled = await runCli(['--no-connection-quality', '--only', 'latency'], { NETBLIP_QUALITY_ENABLED: 'true' })
		assert.equal(disabled.code, 0, disabled.stderr)
		assert.doesNotMatch(disabled.stdout, /Connection quality/)
		assert.equal(requests, 9)
	} finally {
		for (const socket of sockets) socket.destroy()
		await new Promise(resolve => server.close(resolve))
	}
})

test('quality sparse stage arrays reject before discovery or progress', async () => {
	let requests = 0
	let progress = 0
	globalThis.fetch = async () => { requests++; throw new Error('Unexpected network request') }
	await assert.rejects(speedtest({ ...enabled, provider: 'fast', stages: Array(1),
		onProgress() { progress++ } }), /stages must be/)
	assert.equal(requests, 0)
	assert.equal(progress, 0)
})

test('quality stage order is snapshotted before progress callbacks can mutate caller options', async () => {
	const calls = mock()
	const stages = ['latency']
	const progress = []
	const result = await speedtest({ ...enabled, stages, latencyUrl: probeUrl, latencySamples: 3,
		onProgress(event) { progress.push(event.stage); stages.push('download') } })
	assert.deepEqual(progress, ['latency'])
	assert.equal(calls.length, 3)
	assert.deepEqual(Object.keys(result.quality).sort(), ['idle', 'probeEndpoint', 'probeMethod', 'unit', 'version'])
})

test('abort between final loaded stage settlement and API continuation rejects result', async () => {
	const controller = new AbortController()
	const reason = new Error('cancel at stage settlement')
	let calls = 0
	globalThis.fetch = async (url) => {
		calls++
		assert.equal(url, downloadUrl)
		return {
			status: 200, headers: new Headers(),
			body: { getReader() { return {
				async read() { return { done: false, value: new Uint8Array(16) } },
				cancel() {},
				releaseLock() { queueMicrotask(() => controller.abort(reason)) },
			} } },
		}
	}
	await assert.rejects(speedtest({ ...enabled, signal: controller.signal, stages: ['download'],
		latencyUrl: probeUrl, downloadUrl, adaptive: { durationMs: 1000, maxDownloadBytes: 16 } }),
		error => error.code === 'NETBLIP_ABORTED' && error.stage === 'download' && error.cause === reason)
	assert.equal(calls, 1)
	assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
})

test('quality abort during loaded probe cancels both lanes and does not save history', async () => {
	const controller = new AbortController()
	const historyFile = join(dir, 'cancelled.json')
	const progress = []
	let probes = 0
	let probeSignal
	let loadSignal
	let resolveLate
	let disposed = 0
	let released = 0
	let cancelled = 0
	globalThis.fetch = async (url, options) => {
		if (url === probeUrl) {
			if (++probes <= 3) return new Response(null, { status: 200 })
			probeSignal = options.signal
			return new Promise(resolve => {
				resolveLate = resolve
				controller.abort()
			})
		}
		assert.equal(url, downloadUrl)
		loadSignal = options.signal
		return {
			status: 200, headers: new Headers(),
			body: { getReader() { return {
				async read() { return { done: false, value: new Uint8Array(8) } },
				cancel() { cancelled++ },
				releaseLock() { released++ },
			} } },
		}
	}
	await assert.rejects(speedtest({ ...enabled, latencyUrl: probeUrl, downloadUrl, latencySamples: 3,
		saveHistory: true, historyFile, signal: controller.signal, onProgress: event => progress.push(event.stage),
		adaptive: { durationMs: 1000, maxDownloadBytes: 16 } }),
		{ code: 'NETBLIP_ABORTED', stage: 'download' })
	assert.deepEqual(progress, ['latency', 'download'])
	assert.equal(probes, 4)
	assert.equal(probeSignal.aborted, true)
	assert.equal(loadSignal.aborted, true)
	assert.equal(cancelled, 1)
	assert.equal(released, 1)
	assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
	resolveLate({ status: 200, body: { cancel() { disposed++ } } })
	await new Promise(resolve => setImmediate(resolve))
	assert.equal(disposed, 1)
	assert.throws(() => readFileSync(historyFile), { code: 'ENOENT' })
})

test('late loaded probe holds the same invocation guard when the next idle stage starts', async () => {
	const progress = []
	let probes = 0
	let resolveLate
	let probeSignal
	let disposed = 0
	globalThis.fetch = async (url, options) => {
		if (url === probeUrl) {
			probes++
			probeSignal = options.signal
			if (probes > 1) return new Response(null, { status: 200 })
			return new Promise(resolve => { resolveLate = resolve })
		}
		assert.equal(url, downloadUrl)
		return {
			status: 200, headers: new Headers(),
			body: { getReader() { return {
				async read() { return { done: false, value: new Uint8Array(8) } },
				cancel() {},
				releaseLock() {},
			} } },
		}
	}
	await assert.rejects(speedtest({ ...enabled, latencyUrl: probeUrl, downloadUrl,
		stages: ['download', 'latency'], latencySamples: 3,
		adaptive: { durationMs: 1000, maxDownloadBytes: 16 },
		onProgress: event => progress.push(event.stage) }), /All latency probes failed/)
	assert.deepEqual(progress, ['download', 'latency'])
	assert.equal(probes, 1)
	assert.equal(probeSignal.aborted, true)
	resolveLate({ status: 200, body: { cancel() { disposed++ } } })
	await new Promise(resolve => setImmediate(resolve))
	assert.equal(disposed, 1)
	// A separate invocation owns a fresh guard.
	const result = await speedtest({ ...enabled, latencyUrl: probeUrl, stages: ['latency'], latencySamples: 3 })
	assert.equal(result.quality.idle.status, 'ok')
	assert.equal(probes, 4)
})

test('quality public range probes preserve signed URL and strict one-byte protocol', async () => {
	const signed = 'https://fixture.nflxvideo.net/probe?sig=A%2FB%3D&order=2'
	const calls = []
	globalThis.fetch = async (url, options) => {
		calls.push({ url, options })
		return new Response(new Uint8Array([1]), {
			status: 206, headers: { 'Content-Range': 'bytes 0-0/1024', 'Content-Length': '1', 'Content-Encoding': 'identity' },
		})
	}
	const result = await speedtest({ ...enabled, latencyUrl: signed, stages: ['latency'], latencySamples: 3 })
	assert.equal(result.quality.probeMethod, 'range')
	assert.equal(result.quality.idle.status, 'ok')
	assert.equal(calls.length, 3)
	for (const call of calls) {
		assert.equal(call.url, signed)
		assert.equal(call.options.method, 'GET')
		assert.equal(call.options.redirect, 'error')
		assert.deepEqual(call.options.headers, { Range: 'bytes=0-0', 'Accept-Encoding': 'identity' })
	}
	assert.ok(!JSON.stringify(result.quality).includes('fixture.nflxvideo.net'))
	assert.ok(!JSON.stringify(result.quality).includes('A%2FB'))
})
