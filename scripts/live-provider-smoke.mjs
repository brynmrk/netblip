import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { speedtest } from '../src/index.js'
import { measureAdaptiveUpload } from '../src/adaptive-upload.js'
import { uploadTransport } from '../src/upload-transport.js'
import { resolveProvider } from '../src/providers.js'

// Existing workflow is manual for current branches. Keep the historical
// validator available via direct invocation or --legacy; the manual gate
// now exercises quality without modifying workflow permissions or triggers.
if (process.argv.includes('--quality') ||
	(process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' && !process.argv.includes('--legacy'))) {
	try { await (await import('./live-quality-smoke.mjs')).runLiveQuality() }
	catch { console.error('Live quality validation failed before completion (details redacted)'); process.exitCode = 1 }
} else {
// Ignore inherited netblip configuration, including endpoint overrides.
for (const key of Object.keys(process.env)) {
	if (key.startsWith('NETBLIP_')) delete process.env[key]
}
console.log(JSON.stringify({ node: process.version, platform: process.platform, providerTimeoutMs: 15000 }))
const home = mkdtempSync(join(tmpdir(), 'netblip-live-'))
process.env.HOME = process.env.USERPROFILE = home
process.env.NETBLIP_CONFIG = join(home, 'empty.json')
const { writeFileSync } = await import('node:fs')
writeFileSync(process.env.NETBLIP_CONFIG, '{}')
const original = globalThis.fetch
const warn = console.warn
console.warn = () => console.log('provider warning (details redacted)')
let failed = false
let inconclusive = false
let expectedUrl
let fixedFastLimit = 0
let observed = []
let discovery = []
globalThis.fetch = async (url, options) => {
	const target = new URL(url)
	const phase = target.hostname === 'fast.com' ? (target.pathname === '/' ? 'homepage' : 'bundle') : target.hostname === 'api.fast.com' ? 'api' : options?.headers?.Range === 'bytes=0-0' && target.hostname.endsWith('.nflxvideo.net') ? 'cdn-probe' : null
	const event = phase ? { phase, elapsedMs: 0, state: 'pending' } : null
	const started = performance.now()
	if (event) discovery.push(event)
	let response
	try {
		response = await original(url, options)
		if (event) { event.state = 'headers'; event.status = response.status }
	} catch (error) {
		if (event) event.state = options?.signal?.aborted ? 'aborted' : 'failed'
		throw error
	} finally {
		if (event) event.elapsedMs = Math.round(performance.now() - started)
	}
	// Capture CDN body completion separately from header arrival. Never print URLs.
	if (event?.phase === 'cdn-probe' && response.body) {
		const getReader = response.body.getReader.bind(response.body)
		response.body.getReader = (...args) => {
			const reader = getReader(...args)
			return {
				async read() {
					try {
						const chunk = await reader.read()
						if (chunk.done) { event.bodyState = 'complete'; event.bodyElapsedMs = Math.round(performance.now() - started) }
						return chunk
					} catch (error) {
						event.bodyState = options?.signal?.aborted ? 'aborted' : 'failed'
						event.bodyElapsedMs = Math.round(performance.now() - started)
						throw error
					}
				},
				cancel() { event.bodyState ??= 'cancelled'; return reader.cancel() },
				releaseLock() { reader.releaseLock() },
			}
		}
	}
	// Fixed mode has no built-in download byte budget. Refuse an oversized
	// object or a stream crossing the cap, rather than report partial fixed Mbps.
	if (fixedFastLimit && target.hostname.endsWith('.nflxvideo.net') && !phase) {
		const limit = fixedFastLimit
		const budgetError = () => Object.assign(new Error('Fixed Fast probe exceeds validation budget'), { code: 'LIVE_FIXED_BUDGET', stage: 'download' })
		const length = response.headers.get('content-length')
		if (length !== null && Number(length) > limit) {
			await response.body?.cancel()
			throw budgetError()
		}
		if (response.body) {
			const getReader = response.body.getReader.bind(response.body)
			response.body.getReader = (...args) => {
				const reader = getReader(...args)
				let bytes = 0
				return {
					async read() {
						const chunk = await reader.read()
						if (!chunk.done) {
							bytes += chunk.value.byteLength
							if (bytes > limit) throw budgetError()
						}
						return chunk
					},
					cancel() { return reader.cancel() },
					releaseLock() { reader.releaseLock() },
				}
			}
		}
	}
	if (options?.redirect === 'error') {
		const encoding = response.headers.get('content-encoding') ?? 'identity'
		const preserved = expectedUrl === undefined || String(url) === expectedUrl
		observed.push({ status: response.status, identity: encoding.toLowerCase() === 'identity', preserved })
	}
	return response
}
async function run(name, operation) {
	const start = performance.now()
	observed = []
	discovery = []
	try {
		const result = await operation()
		console.log(JSON.stringify({ name, ok: !result?.inconclusive, elapsedMs: Math.round(performance.now() - start), result, downloadResponses: observed, discovery }))
	} catch (error) {
		failed = true
		console.log(JSON.stringify({ name, ok: false, elapsedMs: Math.round(performance.now() - start), code: ['NETBLIP_NO_SAMPLE', 'NETBLIP_ABORTED', 'NETBLIP_TIMEOUT', 'ERR_ASSERTION', 'LIVE_FIXED_BUDGET'].includes(error.code) ? error.code : null, stage: ['download', 'upload', 'provider', 'latency'].includes(error.stage) ? error.stage : null, downloadResponses: observed, discovery }))
	}
}
const adaptive = { durationMs: 2000, maxDownloadBytes: 2097152, maxUploadBytes: 2097152, maxUploadProbeBytes: 262144 }
const base = { measurementMode: 'adaptive', adaptive, latencySamples: 1, saveHistory: false, downloadTimeoutMs: 8000, uploadTimeoutMs: 8000 }
console.log(JSON.stringify({ budgets: { adaptive, warmup: { durationMs: 2000, warmupDurationMs: 50, maxDownloadBytes: 33554432, maxUploadBytes: 8388608, maxUploadProbeBytes: 262144 }, fixedCloudflareDownloadBytes: 1048576, fixedFastDownloadCapBytes: 33554432, fixedUploadBytes: 262144, downloadTimeoutMs: 8000, uploadTimeoutMs: 8000 }, note: 'Application payload budgets, not wire traffic caps' }))
try {
	await run('cloudflare-fixed', async () => {
		const result = await speedtest({ ...base, measurementMode: 'fixed', stages: ['download','upload'], downloadUrl: 'https://speed.cloudflare.com/__down?bytes=1048576', uploadSizeMB: 0.25 })
		assert.ok(result.download > 0 && result.upload > 0)
		return result
	})
	for (const warmupDurationMs of [0, 50]) {
		await run('cloudflare-adaptive-warmup-' + warmupDurationMs, async () => {
			let result
			try {
				result = await speedtest({ ...base, stages: ['download','upload'], adaptive: { ...adaptive, warmupDurationMs, ...(warmupDurationMs ? { maxDownloadBytes: 33554432, maxUploadBytes: 8388608 } : {}) } })
			} catch (error) {
				if (!warmupDurationMs || error.code !== 'NETBLIP_NO_SAMPLE') throw error
				assert.ok(observed.length && observed.every(r => r.status === 200 && r.identity))
				inconclusive = true
				return { inconclusive: true, reason: 'warmup-no-sample', stage: error.stage === 'upload' ? 'upload' : 'download' }
			}
			assert.ok(result.download > 0 && result.upload > 0)
			assert.ok(observed.length && observed.every(r => r.status === 200 && r.identity))
			return result
		})
	}
	await run('warmup-budget-exhaustion', async () => {
		await assert.rejects(speedtest({ ...base, stages: ['download'], adaptive: { ...adaptive, warmupDurationMs: 2000, maxDownloadBytes: 1 } }), { code: 'NETBLIP_NO_SAMPLE', stage: 'download' })
		assert.ok(observed.length && observed.every(r => r.status === 200 && r.identity))
		return { expectedNoSample: true }
	})
	await run('native-https-upload-status', async () => {
		const statuses = []
		const mbps = await measureAdaptiveUpload('https://speed.cloudflare.com/__up', { ...adaptive, timeoutMs: 8000 }, {
			fetch: async (url, options) => {
				assert.equal(new URL(url).protocol, 'https:')
				const response = await uploadTransport(url, options)
				statuses.push(response.status)
				return response
			},
		})
		assert.ok(mbps > 0 && statuses.length && statuses.every(status => status >= 200 && status < 300))
		return { mbps, statuses }
	})
	await run('fast-discovery-and-signed-download', async () => {
		const provider = await resolveProvider('fast')
		console.log(JSON.stringify({ resolvedProvider: provider.provider }))
		assert.equal(provider.provider, 'fast')
		expectedUrl = provider.downloadUrl
		try {
			const result = await speedtest({ ...base, provider: 'cloudflare', stages: ['download'], downloadUrl: expectedUrl })
			assert.ok(result.download > 0)
			assert.ok(observed.length && observed.every(r => r.status === 200 && r.identity && r.preserved))
			return { download: result.download, endpointCategory: 'fast-signed' }
		} finally { expectedUrl = undefined }
	})
	await run('fast-fixed-public-routing', async () => {
		fixedFastLimit = 33554432
		try {
			const result = await speedtest({ ...base, measurementMode: 'fixed', provider: 'fast', stages: ['latency','download','upload'], uploadSizeMB: 0.25 })
			assert.equal(result.provider, 'fast')
			assert.ok(result.download > 0 && result.upload > 0 && result.latency.avg >= 0)
			return { provider: result.provider, download: result.download, upload: result.upload, latency: result.latency }
		} catch (error) {
			if (error.code !== 'LIVE_FIXED_BUDGET') throw error
			inconclusive = true
			return { inconclusive: true, reason: 'fixed-fast-object-exceeds-budget' }
		} finally { fixedFastLimit = 0 }
	})
	await run('fast-public-routing', async () => {
		const result = await speedtest({ ...base, provider: 'fast', stages: ['latency','download','upload'] })
		assert.equal(result.provider, 'fast')
		assert.ok(result.download > 0 && result.upload > 0)
		assert.ok(observed.length && observed.every(r => r.status === 200 && r.identity))
		return { provider: result.provider, download: result.download, upload: result.upload, latency: result.latency }
	})
	await run('forced-fast-fallback', async () => {
		const liveFetch = globalThis.fetch
		let injected = 0
		globalThis.fetch = (url, options) => {
			if (new URL(url).hostname !== 'api.fast.com') return liveFetch(url, options)
			injected++
			return Promise.resolve(new Response('', { status: 503 }))
		}
		try {
			const result = await speedtest({ ...base, provider: 'fast', stages: ['download'] })
			assert.equal(result.provider, 'cloudflare')
			assert.equal(injected, 1)
			assert.ok(result.download > 0 && observed.length && observed.every(r => r.status === 200 && r.identity))
			return result
		} finally { globalThis.fetch = liveFetch }
	})
	await run('cancellation', async () => {
		const controller = new AbortController()
		const liveFetch = globalThis.fetch
		let dispatched = false
		globalThis.fetch = (url, options) => {
			const pending = liveFetch(url, options)
			if (options?.redirect === 'error') {
				dispatched = true
				controller.abort()
			}
			return pending
		}
		try {
			await assert.rejects(speedtest({ ...base, stages: ['download'], signal: controller.signal }), { code: 'NETBLIP_ABORTED' })
			assert.ok(dispatched)
			return { aborted: true, dispatched }
		} finally { globalThis.fetch = liveFetch }
	})
} finally {
	globalThis.fetch = original
	console.warn = warn
	rmSync(home, { recursive: true, force: true })
}
console.log(JSON.stringify({ summary: failed ? 'failed' : inconclusive ? 'inconclusive' : 'passed' }))
if (failed || inconclusive) process.exitCode = 1

}
