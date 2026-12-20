import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once, getEventListeners } from 'node:events'
import { mkdtempSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { speedtest } from '../src/index.js'

export const QUALITY_LIMITS = Object.freeze({
	enabled: true, sampleIntervalMs: 100, probeTimeoutMs: 1000, maxProbesPerStage: 8,
})
export const LIVE_ADAPTIVE = Object.freeze({
	durationMs: 1500, warmupDurationMs: 0, maxDownloadBytes: 2097152,
	maxUploadBytes: 2097152, maxUploadProbeBytes: 262144,
})
const metrics = ['avgMs', 'minMs', 'maxMs', 'p50Ms', 'p95Ms', 'jitterMs']
export function validateQualityResult(result, {
	stages = ['latency', 'download', 'upload'], latencySamples = 3, maxProbesPerStage = 8,
	probeEndpoint, probeMethod, loadEndpoints = {},
} = {}) {
	assert.equal(result.unit, 'Mbps')
	const q = result.quality
	assert.equal(q.version, 1)
	assert.equal(q.unit, 'ms')
	assert.ok(['cloudflare', 'fast', 'custom'].includes(q.probeEndpoint))
	assert.ok(['head', 'range'].includes(q.probeMethod))
	if (probeEndpoint) assert.equal(q.probeEndpoint, probeEndpoint)
	if (probeMethod) assert.equal(q.probeMethod, probeMethod)
	assert.deepEqual(Object.keys(q).sort(), ['version', 'unit', 'probeEndpoint', 'probeMethod',
		...stages.map(stage => stage === 'latency' ? 'idle' : stage)].sort())
	for (const stage of stages) {
		const phase = q[stage === 'latency' ? 'idle' : stage]
		const count = stage === 'latency' ? latencySamples : maxProbesPerStage
		const keys = ['status', 'attempted', 'successful', 'failed', 'discarded', ...metrics]
		if (stage !== 'latency') keys.push('loadEndpoint', 'pathRelation', 'latencyIncreaseMs', 'deltaStatus')
		assert.deepEqual(Object.keys(phase).sort(), keys.sort())
		assert.ok(['attempted', 'successful', 'failed', 'discarded'].every(key =>
			Number.isSafeInteger(phase[key]) && phase[key] >= 0 && phase[key] <= count))
		assert.equal(phase.attempted, phase.successful + phase.failed + phase.discarded)
		assert.ok(['ok', 'insufficient', 'failed', 'unsupported'].includes(phase.status))
		assert.equal(phase.status === 'ok', phase.successful >= 3)
		if (phase.status === 'failed') assert.ok(phase.attempted > 0 && phase.failed === phase.attempted)
		if (phase.status === 'unsupported') assert.ok(stage !== 'latency' && phase.successful === 0)
		if (phase.status === 'ok') {
			assert.ok(metrics.every(key => Number.isFinite(phase[key]) && phase[key] >= 0))
			assert.ok(['avgMs', 'p50Ms', 'p95Ms'].every(key => phase.minMs <= phase[key] && phase[key] <= phase.maxMs))
			assert.ok(phase.p50Ms <= phase.p95Ms)
		} else assert.ok(metrics.every(key => phase[key] === null))
		if (stage === 'latency') {
			assert.ok(Number.isFinite(result.latency.avg) && result.latency.avg >= 0)
			assert.ok(phase.successful > 0)
			continue
		}
		assert.ok(Number.isFinite(result[stage]) && result[stage] >= 0)
		assert.ok(['cloudflare', 'fast', 'custom'].includes(phase.loadEndpoint))
		if (loadEndpoints[stage]) assert.equal(phase.loadEndpoint, loadEndpoints[stage])
		const relation = q.probeEndpoint === 'custom' || phase.loadEndpoint === 'custom' ?
			'custom-or-unknown' : q.probeEndpoint === phase.loadEndpoint ? 'same-provider' : 'different-provider'
		assert.equal(phase.pathRelation, relation)
		const expected = !stages.includes('latency') ? 'no-idle' :
			stages.indexOf('latency') > stages.indexOf(stage) ? 'idle-after-load' :
			q.idle.status !== 'ok' ? 'insufficient-idle' : phase.status !== 'ok' ? 'insufficient-loaded' : 'ok'
		assert.equal(phase.deltaStatus, expected)
		if (expected === 'ok') {
			assert.ok(Number.isFinite(phase.latencyIncreaseMs))
			assert.ok(Math.abs(phase.latencyIncreaseMs - (phase.avgMs - q.idle.avgMs)) <= 0.02 + 1e-12)
		} else assert.equal(phase.latencyIncreaseMs, null)
	}
	return q
}

function resources() {
	const counts = {}
	for (const type of process.getActiveResourcesInfo()) counts[type] = (counts[type] ?? 0) + 1
	const memory = process.memoryUsage()
	return { resources: counts, rss: memory.rss, heapUsed: memory.heapUsed, external: memory.external, arrayBuffers: memory.arrayBuffers }
}

async function until(predicate, timeout = 2000) {
	const end = performance.now() + timeout
	while (!predicate()) {
		assert.ok(performance.now() < end, 'Native resource did not drain')
		await delay(10)
	}
}

async function fixture(operation) {
	const dir = mkdtempSync(join(tmpdir(), 'netblip-native-quality-'))
	const old = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('NETBLIP_')))
	for (const key of Object.keys(old)) delete process.env[key]
	process.env.NETBLIP_CONFIG = join(dir, 'config.json')
	writeFileSync(process.env.NETBLIP_CONFIG, '{}')
	const sockets = new Set()
	const state = { requests: [], pending: 0, sockets, onRequest: null, uploadBytes: 0, closed: 0 }
	const server = createServer((req, res) => {
		const path = new URL(req.url, 'http://loopback').pathname
		state.requests.push({ path, method: req.method, at: performance.now() })
		state.pending++
		res.once('close', () => { state.pending--; state.closed++ })
		if (state.onRequest?.(path, req, res)) return
		if (path === '/probe') return res.end()
		if (path === '/short') return res.end(Buffer.alloc(32768))
		if (path === '/upload') {
			req.on('data', data => { state.uploadBytes += data.length })
			req.on('end', () => res.end('ok'))
			return
		}
		res.writeHead(404).end()
	})
	server.on('connection', socket => {
		sockets.add(socket)
		socket.once('close', () => sockets.delete(socket))
	})
	try {
		server.listen(0, '127.0.0.1')
		await once(server, 'listening')
		const url = 'http://127.0.0.1:' + server.address().port
		const historyFile = join(dir, 'history.json')
		const options = {
			measurementMode: 'adaptive', adaptive: { durationMs: 500, maxDownloadBytes: 32768,
				maxUploadBytes: 32768, maxUploadProbeBytes: 32768 }, connectionQuality: { ...QUALITY_LIMITS },
			latencySamples: 3, latencyTimeoutMs: 1500, downloadTimeoutMs: 2000, uploadTimeoutMs: 2000,
			latencyUrl: url + '/probe?private=fixture', downloadUrl: url + '/short', uploadUrl: url + '/upload',
			saveHistory: false, historyFile,
		}
		return await operation({ state, options, url, historyFile })
	} finally {
		for (const socket of sockets) socket.destroy()
		if (server.listening) await new Promise(resolve => server.close(resolve))
		for (const key of Object.keys(process.env).filter(key => key.startsWith('NETBLIP_'))) delete process.env[key]
		Object.assign(process.env, old)
		rmSync(dir, { recursive: true, force: true })
	}
}

async function quiet(state, ms = 220) {
	await until(() => state.pending === 0)
	const dispatched = state.requests.length
	await delay(ms)
	assert.equal(state.requests.length, dispatched, 'Request dispatched after stage ended')
	assert.equal(state.pending, 0)
}

// Native HTTP, no global transport mocks; tests verify lifecycle behavior,
// not network throughput or empirical speed accuracy.
export async function shortNativeRuns(repeats = 4) {
	assert.ok(Number.isSafeInteger(repeats) && repeats >= 1 && repeats <= 8)
	return fixture(async ({ state, options }) => {
		const samples = []
		const before = resources()
		for (let i = 0; i < repeats; i++) {
			const controller = new AbortController()
			const start = state.requests.length
			const result = await speedtest({ ...options, signal: controller.signal })
			const q = validateQualityResult(result, { probeEndpoint: 'custom', probeMethod: 'head',
				loadEndpoints: { download: 'custom', upload: 'custom' } })
			assert.equal(q.idle.status, 'ok')
			assert.equal(q.download.attempted, 0)
			assert.equal(q.download.status, 'insufficient')
			assert.notEqual(q.upload.status, 'ok')
			assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
			await quiet(state)
			const events = state.requests.slice(start)
			assert.equal(events.filter(event => event.path === '/short').length, 1)
			assert.equal(events.filter(event => event.path === '/upload').length, 1)
			assert.ok(events.filter(event => event.path === '/probe').length <= 3 + QUALITY_LIMITS.maxProbesPerStage)
			assert.equal(state.uploadBytes, (i + 1) * 32768)
			samples.push({ ...resources(), openServerSockets: state.sockets.size, pendingResponses: state.pending })
		}
		// Native upload agent:false must close; fetch may retain idle pool
		// sockets. Retain an empirical observation, not a zero-handle claim.
		const beforeClose = { ...resources(), openServerSockets: state.sockets.size }
		for (const socket of state.sockets) socket.destroy()
		await until(() => state.sockets.size === 0)
		return { repeats, before, samples, beforeClose, afterSocketClose: resources(), serverSocketsAfterClose: state.sockets.size,
			note: 'RSS/heap/active resources are empirical; idle fetch pool sockets may persist until server close' }
	})
}

export async function cancelNativeLoadedProbe() {
	return fixture(async ({ state, options, url, historyFile }) => {
		const controller = new AbortController()
		let loaded = false
		let cancelled = false
		state.onRequest = (path, req, res) => {
			if (path === '/stall-download') {
				loaded = true
				res.writeHead(200)
				res.write(Buffer.alloc(1024))
				return true
			}
			if (path === '/probe' && loaded) {
				cancelled = true
				controller.abort()
				// No response: native abort must close this request.
				return true
			}
			return false
		}
		const start = performance.now()
		await assert.rejects(speedtest({ ...options, downloadUrl: url + '/stall-download',
			adaptive: { ...options.adaptive, durationMs: 1500 }, signal: controller.signal,
			saveHistory: true }), { code: 'NETBLIP_ABORTED', stage: 'download' })
		assert.ok(cancelled)
		assert.ok(performance.now() - start < 3000)
		assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
		assert.equal(existsSync(historyFile), false)
		await quiet(state)
		assert.equal(state.requests.filter(event => event.path === '/upload').length, 0)
		return { cancelled, elapsedMs: Math.round(performance.now() - start), requests: state.requests.length,
			pendingResponses: state.pending, activeResources: resources() }
	})
}

export async function nativeDeadlineParity() {
	return fixture(async ({ state, options, url }) => {
		state.onRequest = (path) => path === '/stall-probe'
		const results = []
		for (const enabled of [false, true]) {
			const controller = new AbortController()
			const start = performance.now()
			await assert.rejects(speedtest({ ...options, connectionQuality: { ...QUALITY_LIMITS, enabled },
				latencyUrl: url + '/stall-probe', stages: ['latency'], latencyTimeoutMs: 250, signal: controller.signal }),
				{ code: 'NETBLIP_TIMEOUT', stage: 'latency' })
			const elapsedMs = performance.now() - start
			// Coarse wall-clock slack for scheduled CI workers; both must
			// respect the same configured hard deadline/error code.
			assert.ok(elapsedMs < 1500)
			assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
			await quiet(state)
			results.push({ enabled, timeoutMs: 250, elapsedMs: Math.round(elapsedMs) })
		}
		return { results, pendingResponses: state.pending, activeResources: resources() }
	})
}

export async function nativeUploadAcknowledgementWindow() {
	return fixture(async ({ state, options, url }) => {
		let bodyComplete = false
		let afterBodyProbes
		let checks = 0
		let timer
		state.onRequest = (path, req, res) => {
			if (path !== '/delayed-upload') return false
			req.resume()
			req.once('end', () => {
				bodyComplete = true
				// Allow any earlier native request to reach the server before
				// observing a stable post-body acknowledgement interval.
				timer = setTimeout(() => {
					afterBodyProbes = state.requests.filter(event => event.path === '/probe').length
					timer = setTimeout(() => {
						checks++
						res.end('ok')
					}, 220)
				}, 80)
				res.once('close', () => clearTimeout(timer))
			})
			return true
		}
		try {
			const result = await speedtest({ ...options, uploadUrl: url + '/delayed-upload', stages: ['upload'],
				adaptive: { ...options.adaptive, durationMs: 1000 } })
			const q = validateQualityResult(result, { stages: ['upload'], probeEndpoint: 'custom', probeMethod: 'head' })
			assert.ok(bodyComplete && checks === 1)
			assert.notEqual(q.upload.status, 'ok')
			await quiet(state)
			assert.equal(state.requests.filter(event => event.path === '/probe').length, afterBodyProbes)
			return { quality: q.upload, acknowledgementDelayMs: 300, pendingResponses: state.pending }
		} finally { clearTimeout(timer) }
	})
}
