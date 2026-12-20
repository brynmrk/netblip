import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { getEventListeners } from 'node:events'
import { fileURLToPath } from 'node:url'
import { speedtest } from '../src/index.js'
import { QUALITY_LIMITS, LIVE_ADAPTIVE, validateQualityResult, shortNativeRuns,
	cancelNativeLoadedProbe, nativeDeadlineParity, nativeUploadAcknowledgementWindow } from './quality-validation.mjs'

const cloudflareProbe = 'https://speed.cloudflare.com/__down?bytes=0'
const base = {
	measurementMode: 'adaptive', adaptive: { ...LIVE_ADAPTIVE },
	connectionQuality: { ...QUALITY_LIMITS }, latencySamples: 3, saveHistory: false,
	providerTimeoutMs: 12000, latencyTimeoutMs: 6000, downloadTimeoutMs: 6000, uploadTimeoutMs: 6000,
}
const knownCodes = ['NETBLIP_TIMEOUT', 'NETBLIP_ABORTED', 'NETBLIP_NO_SAMPLE', 'ERR_ASSERTION', 'LIVE_REQUEST_BUDGET', 'LIVE_DISCOVERY_BUDGET']
const knownStages = ['provider', 'latency', 'download', 'upload']
function category(url) {
	const { hostname } = new URL(url)
	return hostname === 'speed.cloudflare.com' ? 'cloudflare' :
		hostname === 'fast.com' || hostname === 'api.fast.com' ? 'fast-discovery' :
		hostname === 'nflxvideo.net' || hostname.endsWith('.nflxvideo.net') ? 'fast' : 'unexpected'
}
function print(value) { console.log(JSON.stringify(value)) }

// Never print the fetched URLs, body, headers, tokens, exception messages
// or arbitrary error codes. Bound actual invocations and discovery responses
// independently of the product's application payload ceilings.
export async function runLiveQuality() {
	const repo = fileURLToPath(new URL('../', import.meta.url))
	const git = args => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim()
	const sha = git(['rev-parse', 'HEAD'])
	assert.match(sha, /^[a-f0-9]{40}$/)
	assert.equal(git(['status', '--porcelain', '--untracked-files=no']), '', 'Tracked checkout must be clean')
	const environment = process.env.GITHUB_ACTIONS === 'true' ? 'github-hosted-or-self-hosted' :
		process.argv.includes('--residential') ? 'residential-self-reported' : 'local-unspecified'
	print({ schema: 1, sha, node: process.version, platform: process.platform, arch: process.arch, environment,
		settings: base, limits: { cases: 7, requestsPerCase: 280, discoveryBodyBytesPerResponse: 2097152,
			totalWallMs: 180000, applicationThroughputBytesPerFullRun: 4194304, maxMeasurementProbes: 19 },
		note: 'Application payload caps, not wire traffic limits. Compatibility, not speed accuracy.' })
	const oldEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('NETBLIP_')))
	for (const key of Object.keys(oldEnv)) delete process.env[key]
	const home = mkdtempSync(join(tmpdir(), 'netblip-live-quality-'))
	const oldHome = process.env.HOME, oldProfile = process.env.USERPROFILE
	process.env.HOME = process.env.USERPROFILE = home
	process.env.NETBLIP_CONFIG = join(home, 'empty.json')
	writeFileSync(process.env.NETBLIP_CONFIG, '{}')
	const original = globalThis.fetch
	const warn = console.warn
	console.warn = () => print({ providerWarning: true })
	let failed = 0, inconclusive = 0, passed = 0
	let stage = 'provider', events = [], observer, forceFallback = false, failLoaded = false, abortController
	let stopped = false
	const watchdog = setTimeout(() => {
		print({ summary: 'failed', reason: 'validation-wall-limit' })
		process.exit(1)
	}, 180000)
	async function boundedDiscovery(response) {
		if (!response.ok || !response.body) return response
		const reader = response.body.getReader()
		const chunks = []
		let size = 0, complete = false
		try {
			for (;;) {
				const { done, value } = await reader.read()
				if (done) { complete = true; break }
				size += value.byteLength
				if (size > 2097152) throw Object.assign(new Error('Discovery body budget'), { code: 'LIVE_DISCOVERY_BUDGET' })
				chunks.push(value)
			}
			return new Response(Buffer.concat(chunks.map(chunk => Buffer.from(chunk))), {
				status: response.status, headers: { 'content-type': response.headers.get('content-type') ?? 'application/octet-stream' },
			})
		} finally {
			if (!complete) void reader.cancel().catch(() => {})
			reader.releaseLock()
		}
	}
	globalThis.fetch = async (url, options = {}) => {
		const endpoint = category(url)
		assert.notEqual(endpoint, 'unexpected')
		if (stopped || events.length >= 280) {
			events.push({ stage, endpoint, rejectedDispatch: true })
			throw Object.assign(new Error('Dispatch outside validation budget'), { code: 'LIVE_REQUEST_BUDGET' })
		}
		const probe = stage !== 'provider' && (options.method === 'HEAD' || options.headers?.Range === 'bytes=0-0')
		const event = { stage, endpoint, probe, status: null }
		events.push(event)
		if (probe) {
			observer ??= String(url)
			event.sameObserver = observer === String(url)
			event.strict = options.redirect === 'error' && options.cache === 'no-store' &&
				(options.method === 'HEAD' || (options.method === 'GET' && options.headers?.['Accept-Encoding'] === 'identity'))
		}
		if (forceFallback && stage === 'provider' && endpoint === 'fast-discovery') {
			event.injected = true
			event.status = 503
			return new Response(null, { status: 503 })
		}
		if (failLoaded && probe && stage === 'download') {
			event.injected = true
			event.status = 503
			return new Response(null, { status: 503 })
		}
		const pending = original(url, options)
		if (abortController && stage === 'download' && !probe) abortController.abort()
		try {
			const response = await pending
			event.status = response.status
			if (stage === 'provider' && endpoint === 'fast-discovery') return boundedDiscovery(response)
			return response
		} catch (error) {
			event.aborted = options.signal?.aborted === true
			throw error
		}
	}
	function options(overrides = {}) {
		return { ...base, ...overrides, onProgress(event) { stage = event.stage } }
	}
	async function run(name, operation) {
		stage = 'provider'; events = []; observer = undefined; stopped = false
		const start = performance.now()
		let outcome = 'passed', detail
		try { detail = await operation(); if (detail?.inconclusive) outcome = 'inconclusive' }
		catch (error) {
			outcome = 'failed'
			detail = { code: knownCodes.includes(error?.code) ? error.code : null,
				stage: knownStages.includes(error?.stage) ? error.stage : null }
		}
		stopped = true
		const count = events.length
		await delay(250)
		const probes = events.filter(event => event.probe)
		const counts = Object.fromEntries(['provider', 'latency', 'download', 'upload'].map(s => [s, events.filter(e => e.stage === s).length]))
		if (events.length !== count || count > 280 || events.some(e => e.rejectedDispatch) ||
			probes.some(e => !e.sameObserver || !e.strict)) outcome = 'failed'
		if (outcome === 'passed') passed++
		else if (outcome === 'inconclusive') inconclusive++
		else failed++
		print({ name, outcome, elapsedMs: Math.round(performance.now() - start), detail, counts,
			strictProbes: probes.length, probeStatuses: probes.map(e => e.status),
			rejectedDispatches: events.filter(e => e.rejectedDispatch).length, postResultDispatches: events.length - count,
			discovery: events.filter(e => e.stage === 'provider').map(e => ({ endpoint: e.endpoint, status: e.status, injected: e.injected === true, aborted: e.aborted === true })) })
	}
	try {
		await run('cloudflare-quality', async () => {
			const result = await speedtest(options())
			assert.equal(result.provider, 'cloudflare')
			return validateQualityResult(result, { probeEndpoint: 'cloudflare', probeMethod: 'head',
				loadEndpoints: { download: 'cloudflare', upload: 'cloudflare' } })
		})
		await run('fast-quality', async () => {
			const result = await speedtest(options({ provider: 'fast' }))
			if (result.provider !== 'fast') {
				validateQualityResult(result, { probeEndpoint: 'cloudflare', probeMethod: 'head' })
				return { inconclusive: true, reason: 'natural-fallback', actualProvider: 'cloudflare' }
			}
			return validateQualityResult(result, { probeEndpoint: 'fast', probeMethod: 'range',
				loadEndpoints: { download: 'fast', upload: 'cloudflare' } })
		})
		await run('forced-fast-fallback-quality', async () => {
			forceFallback = true
			try {
				const result = await speedtest(options({ provider: 'fast' }))
				assert.equal(result.provider, 'cloudflare')
				assert.ok(events.some(event => event.injected && event.stage === 'provider'))
				return validateQualityResult(result, { stages: ['latency', 'download', 'upload'],
					probeEndpoint: 'cloudflare', probeMethod: 'head' })
			} finally { forceFallback = false }
		})
		await run('custom-short-download', async () => {
			const result = await speedtest(options({ latencyUrl: cloudflareProbe,
				downloadUrl: 'https://speed.cloudflare.com/__down?bytes=1', stages: ['download'],
				adaptive: { ...LIVE_ADAPTIVE, maxDownloadBytes: 1 } }))
			const q = validateQualityResult(result, { stages: ['download'], probeEndpoint: 'custom', probeMethod: 'head',
				loadEndpoints: { download: 'custom' } })
			assert.equal(q.download.attempted, 0)
			assert.equal(q.download.status, 'insufficient')
			return q
		})
		await run('loaded-probe-failure', async () => {
			failLoaded = true
			try {
				// Multiple capped 256 KiB chunks/requests increase the chance
				// of an eligible window without requiring a loaded observation.
				const result = await speedtest(options({ downloadUrl: 'https://speed.cloudflare.com/__down?bytes=262144',
					stages: ['latency', 'download'] }))
				const q = validateQualityResult(result, { stages: ['latency', 'download'], probeEndpoint: 'cloudflare', probeMethod: 'head' })
				assert.equal(q.download.successful, 0)
				if (!events.some(event => event.injected)) return { inconclusive: true, reason: 'no-eligible-loaded-window', quality: q }
				return q
			} finally { failLoaded = false }
		})
		await run('provider-hard-timeout', async () => {
			// Deterministic injected discovery stall: no public traffic.
			const live = globalThis.fetch
			let dispatched = 0
			globalThis.fetch = (_url, { signal }) => {
				dispatched++
				return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
			}
			try {
				await assert.rejects(speedtest(options({ provider: 'fast', stages: ['latency'], providerTimeoutMs: 250 })),
					{ code: 'NETBLIP_TIMEOUT', stage: 'provider' })
				assert.equal(dispatched, 1)
				return { injected: true, dispatched, timeoutMs: 250 }
			} finally { globalThis.fetch = live }
		})
		await run('live-cancellation', async () => {
			abortController = new AbortController()
			const controller = abortController
			const historyFile = join(home, 'cancelled.json')
			try {
				await assert.rejects(speedtest(options({ signal: controller.signal, saveHistory: true, historyFile })),
					{ code: 'NETBLIP_ABORTED', stage: 'download' })
				assert.equal(existsSync(historyFile), false)
				assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
				return { aborted: true, historyWritten: false }
			} finally { abortController = undefined }
		})
		// Restore the transport for the native local resource suite.
		globalThis.fetch = original
		for (const [name, operation] of [
			['native-repeated-short-load', () => shortNativeRuns(8)],
			['native-loaded-cancellation', cancelNativeLoadedProbe],
			['native-deadline-parity', nativeDeadlineParity],
			['native-upload-acknowledgement-window', nativeUploadAcknowledgementWindow],
		]) {
			try { print({ name, outcome: 'passed', detail: await operation() }); passed++ }
			catch (error) { print({ name, outcome: 'failed', code: knownCodes.includes(error?.code) ? error.code : null }); failed++ }
		}
	} finally {
		clearTimeout(watchdog)
		globalThis.fetch = original
		console.warn = warn
		for (const key of Object.keys(process.env).filter(key => key.startsWith('NETBLIP_'))) delete process.env[key]
		Object.assign(process.env, oldEnv)
		if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome
		if (oldProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = oldProfile
		rmSync(home, { recursive: true, force: true })
	}
	print({ summary: failed ? 'failed' : inconclusive ? 'inconclusive' : 'passed', passed, failed, inconclusive })
	if (failed || inconclusive) process.exitCode = 1
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	if (!process.argv.includes('--live')) {
		console.error('Explicit --live required; no public requests made.')
		process.exitCode = 1
	} else {
		try { await runLiveQuality() }
		catch { console.error('Live quality validation failed before completion (details redacted)'); process.exitCode = 1 }
	}
}
