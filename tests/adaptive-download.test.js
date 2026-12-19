import { test } from 'node:test'
import assert from 'node:assert/strict'
import { measureAdaptiveDownload } from '../src/adaptive-download.js'
import { createClock, createTransport } from './fixtures/simulated-network.js'

function setup(scripts, options = {}) {
	const clock = createClock()
	const transport = createTransport(clock, scripts)
	const result = measureAdaptiveDownload('https://example.invalid/signed?token=fixture', {
		durationMs: 250, maxDownloadBytes: 1000000, ...options,
	}, { ...clock, fetch: transport.fetch })
	result.catch(() => {})
	return { clock, transport, result }
}

test('adaptive download repeats signed URL and aggregates bytes over elapsed time', async () => {
	const url = 'https://example.invalid/signed?token=fixture'
	const { clock, transport, result } = setup([
		{ url, chunks: [{ bytes: 400000, delayMs: 50 }] },
		{ url, chunks: [{ bytes: 800000, delayMs: 50 }] },
	])
	await clock.advanceTo(100)
	assert.equal(await result, 80)
	assert.equal(transport.requests[1].cancelled, 1)
	assert.equal(transport.requests[1].headers.get('range'), null)
	assert.equal(transport.requests[1].headers.get('accept-encoding'), 'identity')
	assert.equal(transport.requests[1].redirect, 'error')
	transport.assertConsumed()
	transport.assertClean()
})

test('built-in Cloudflare probes use remaining byte budget', async () => {
	const { clock, transport, result } = setup([
		{ url: 'https://speed.cloudflare.com/__down?bytes=1000000', chunks: [{ bytes: 400000, delayMs: 50 }] },
		{ url: 'https://speed.cloudflare.com/__down?bytes=600000', chunks: [{ bytes: 600000, delayMs: 50 }] },
	], { builtinCloudflare: true })
	await clock.advanceTo(100)
	assert.equal(await result, 80)
	transport.assertConsumed()
	transport.assertClean()
})

test('deadline during stalled body returns accumulated sample and releases reader', async () => {
	const { clock, transport, result } = setup([{ chunks: [{ bytes: 500000, delayMs: 50 }, { bytes: 1, delayMs: Infinity }] }])
	await clock.advanceTo(250)
	assert.equal(await result, 16)
	assert.equal(transport.requests[0].released, 1)
	transport.assertClean()
})

test('deadline during stalled headers rejects with no sample', async () => {
	const { clock, transport, result } = setup([{ headersMs: Infinity }])
	const rejected = assert.rejects(result, { code: 'NETBLIP_NO_SAMPLE', stage: 'download' })
	await clock.advanceTo(250)
	await rejected
	transport.assertClean()
})

test('late headers are cancelled without changing settled result', async () => {
	const { clock, transport, result } = setup([{ headersMs: 300, ignoreAbort: true }])
	const rejected = assert.rejects(result, { code: 'NETBLIP_NO_SAMPLE' })
	await clock.advanceTo(250)
	await rejected
	await clock.advanceTo(300)
	assert.equal(transport.requests[0].cancelled, 1)
	transport.assertClean()
})

test('external abort rejects rather than returning partial measurement', async () => {
	const controller = new AbortController()
	const { clock, transport, result } = setup([{ chunks: [{ bytes: 500000, delayMs: 50 }, { bytes: 1, delayMs: Infinity }] }], { signal: controller.signal })
	const rejected = assert.rejects(result, { code: 'NETBLIP_ABORTED', stage: 'download' })
	clock.setTimeout(() => controller.abort(), 100)
	await clock.advanceTo(100)
	await rejected
	transport.assertClean()
})

for (const script of [{ status: 206 }, { status: 302 }, { headers: { 'content-encoding': 'gzip' } }, { chunks: [] }, { error: new Error('transport failure') }, { chunks: [{ error: new Error('read failure') }] }]) {
	test('adaptive download rejects invalid response: ' + JSON.stringify(script), async () => {
		const { clock, transport, result } = setup([script])
		const rejected = assert.rejects(result)
		await clock.advanceTo(0)
		await rejected
		transport.assertClean()
	})
}

test('request cap stops tiny successful probes', async () => {
	const { clock, transport, result } = setup(Array.from({ length: 128 }, () => ({ chunks: [{ bytes: 100, delayMs: 1 }] })))
	await clock.advanceTo(128)
	assert.equal(await result, 0.8)
	transport.assertConsumed()
	transport.assertClean()
})

test('zero elapsed sample is rejected', async () => {
	const { clock, transport, result } = setup([{ chunks: [{ bytes: 1000000 }] }])
	const rejected = assert.rejects(result, { code: 'NETBLIP_NO_SAMPLE' })
	await clock.advanceTo(0)
	await rejected
	transport.assertClean()
})

test('invalid limits reject before dispatch', async () => {
	const { transport, result } = setup([], { timeoutMs: 250 })
	await assert.rejects(result, RangeError)
	assert.equal(transport.requests.length, 0)
	transport.assertClean()
})

test('delayed deadline callback cannot mask expired hard timeout', async () => {
	let time = 0
	const timers = new Map()
	const result = measureAdaptiveDownload('https://example.invalid', { durationMs: 250, timeoutMs: 300 }, {
		now: () => time,
		fetch: () => new Promise(() => {}),
		setTimeout(callback, delay) { timers.set(delay, callback); return delay },
		clearTimeout(id) { timers.delete(id) },
	})
	const rejected = assert.rejects(result, { code: 'NETBLIP_TIMEOUT', stage: 'download' })
	time = 301
	timers.get(250)()
	await rejected
	assert.equal(timers.size, 0)
})

test('external abort observed during planned cancellation wins', async () => {
	const controller = new AbortController()
	const clock = createClock()
	const result = measureAdaptiveDownload('https://example.invalid', { durationMs: 250, signal: controller.signal }, {
		...clock,
		fetch(url, options) {
			options.signal.addEventListener('abort', () => controller.abort(), { once: true })
			return new Promise(() => {})
		},
	})
	const rejected = assert.rejects(result, { code: 'NETBLIP_ABORTED' })
	await clock.advanceTo(250)
	await rejected
	assert.equal(clock.pending(), 0)
})

test('byte budget terminal timestamp excludes synchronous cleanup', async () => {
	let time = 0
	let released = false
	const result = await measureAdaptiveDownload('https://example.invalid', { maxDownloadBytes: 1000 }, {
		now: () => time,
		fetch: async () => ({
			status: 200, headers: new Headers(),
			body: { getReader: () => ({
				async read() { time = 10; return { value: new Uint8Array(1000), done: false } },
				cancel() { time = 100 },
				releaseLock() { released = true },
			}) },
		}),
	})
	assert.equal(result, 0.8)
	assert.equal(released, true)
})

test('HTTP 200 with partial response metadata is rejected', async () => {
	const { clock, transport, result } = setup([{ headers: { 'content-range': 'bytes 0-9/100' } }])
	const rejected = assert.rejects(result, /Invalid adaptive download response/)
	await clock.advanceTo(0)
	await rejected
	transport.assertClean()
})

test('chunk arriving exactly at deadline is not counted', async () => {
	const { clock, transport, result } = setup([{ chunks: [{ bytes: 1000, delayMs: 250 }] }])
	const rejected = assert.rejects(result, { code: 'NETBLIP_NO_SAMPLE' })
	await clock.advanceTo(250)
	await rejected
	transport.assertClean()
})

test('late uncooperative read cannot mutate result and releases lock on settlement', async () => {
	const clock = createClock()
	let released = false
	let cancelled = false
	let reads = 0
	const result = measureAdaptiveDownload('https://example.invalid', { durationMs: 250 }, {
		...clock,
		fetch: async () => ({
			status: 200, headers: new Headers(),
			body: { getReader: () => ({
				read() {
					return new Promise(resolve => clock.setTimeout(() => resolve({ done: false, value: new Uint8Array(1000) }), ++reads === 1 ? 50 : 250))
				},
				cancel() { cancelled = true },
				releaseLock() { released = true },
			}) },
		}),
	})
	await clock.advanceTo(250)
	assert.equal(await result, 0.03)
	assert.equal(cancelled, true)
	assert.equal(released, false)
	await clock.advanceTo(300)
	assert.equal(released, true)
	assert.equal(clock.pending(), 0)
})
