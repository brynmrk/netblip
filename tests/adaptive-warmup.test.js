import { test } from 'node:test'
import assert from 'node:assert/strict'
import { measureAdaptiveDownload } from '../src/adaptive-download.js'
import { measureAdaptiveUpload } from '../src/adaptive-upload.js'
import { createClock, createTransport } from './fixtures/simulated-network.js'

function setup(stage, scripts, options = {}) {
	const clock = createClock()
	const transport = createTransport(clock, scripts)
	const measure = stage === 'download' ? measureAdaptiveDownload : measureAdaptiveUpload
	const result = measure('https://example.invalid/signed?token=fixture', {
		durationMs: 250, warmupDurationMs: 100, ...options,
	}, { ...clock, fetch: transport.fetch })
	result.catch(() => {})
	return { clock, transport, result }
}

test('download excludes warmup bytes and elapsed time but shares byte budget', async () => {
	const { clock, transport, result } = setup('download', [
		{ chunks: [{ bytes: 1000, delayMs: 50 }, { bytes: 9999, delayMs: 100 }] },
		{ chunks: [{ bytes: 3000, delayMs: 50 }] },
	], { maxDownloadBytes: 3000 })
	await clock.advanceTo(150)
	assert.equal(await result, 0.32)
	assert.equal(transport.requests[1].at, 100)
	transport.assertClean()
})

test('upload excludes warmup acknowledgement and reserves interrupted attempts', async () => {
	const { clock, transport, result } = setup('upload', [
		{ headersMs: 50 }, { headersMs: Infinity }, { headersMs: 50 },
	], { maxUploadBytes: 800000 })
	await clock.advanceTo(150)
	assert.equal(await result, 2.17)
	assert.deepEqual(transport.requests.map(r => r.bytes), [262144, 524288, 13568])
	transport.assertClean()
})

for (const stage of ['download', 'upload']) {
	test(stage + ' warmup-only budget exhaustion rejects', async () => {
		const { clock, transport, result } = setup(stage, [{ headersMs: 10, chunks: [{ bytes: 1 }] }], { maxDownloadBytes: 1, maxUploadBytes: 1 })
		const rejected = assert.rejects(result, { code: 'NETBLIP_NO_SAMPLE', stage })
		await clock.advanceTo(10)
		await rejected
		transport.assertClean()
	})

	test(stage + ' shares request cap across phases', async () => {
		const scripts = Array.from({ length: 128 }, () => ({ headersMs: 1, chunks: [{ bytes: 1 }] }))
		const { clock, transport, result } = setup(stage, scripts, { warmupDurationMs: 50, maxUploadProbeBytes: 1 })
		await clock.advanceTo(128)
		assert.equal(await result, 0.01)
		assert.equal(transport.requests.length, 128)
		transport.assertClean()
	})

	test(stage + ' rejects invalid warmup limits before dispatch', async () => {
		const { transport, result } = setup(stage, [], { timeoutMs: 350 })
		await assert.rejects(result, RangeError)
		transport.assertClean()
	})

	test(stage + ' external abort during warmup prevents measurement', async () => {
		const controller = new AbortController()
		const { clock, transport, result } = setup(stage, [{ headersMs: Infinity }], { signal: controller.signal })
		const rejected = assert.rejects(result, { code: 'NETBLIP_ABORTED', stage })
		await clock.advanceTo(50)
		controller.abort()
		await rejected
		assert.equal(transport.requests.length, 1)
		transport.assertClean()
	})

	test(stage + ' noncooperative warmup cannot overlap measured request', async () => {
		const { clock, transport, result } = setup(stage, [{ headersMs: 500, ignoreAbort: true }], { timeoutMs: 400 })
		const rejected = assert.rejects(result, { code: 'NETBLIP_TIMEOUT', stage })
		await clock.advanceTo(400)
		await rejected
		assert.equal(transport.requests.length, 1)
		await clock.advanceTo(500)
		transport.assertClean()
	})

	test(stage + ' unexpected warmup failure rejects entire stage', async () => {
		const { clock, transport, result } = setup(stage, [{ status: 503 }])
		const rejected = assert.rejects(result, /Invalid adaptive download response|Upload probe failed/)
		await clock.advanceTo(0)
		await rejected
		transport.assertClean()
	})
}

test('download waits for asynchronous warmup cancellation before measured dispatch', async () => {
	const clock = createClock()
	const dispatches = []
	let releaseCleanup
	const cleanup = new Promise(resolve => { releaseCleanup = resolve })
	const result = measureAdaptiveDownload('https://example.invalid', {
		durationMs: 250, warmupDurationMs: 100, maxDownloadBytes: 1000,
	}, { ...clock, async fetch(url, options) {
		dispatches.push(clock.now())
		const first = dispatches.length === 1
		let reads = 0
		return { status: 200, headers: new Headers(), body: { getReader() {
			return {
				read() {
					if (!first) return new Promise(resolve => clock.setTimeout(() => resolve({ value: new Uint8Array(1000), done: false }), 50))
					if (!reads++) return Promise.resolve({ value: new Uint8Array(500), done: false })
					return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }))
				},
				cancel() { return first ? cleanup : Promise.resolve() },
				releaseLock() {},
			}
		} } }
	} })
	result.catch(() => {})
	await clock.advanceTo(150)
	assert.deepEqual(dispatches, [0])
	releaseCleanup()
	await clock.flush()
	await clock.advanceTo(200)
	assert.equal(await result, 0.08)
	assert.deepEqual(dispatches, [0, 150])
	assert.equal(clock.pending(), 0)
})

test('upload waits for late warmup response disposal before measurement', async () => {
	const clock = createClock()
	const dispatches = []
	let releaseCleanup
	const cleanup = new Promise(resolve => { releaseCleanup = resolve })
	const result = measureAdaptiveUpload('https://example.invalid', {
		durationMs: 250, warmupDurationMs: 100, maxUploadBytes: 1000, maxUploadProbeBytes: 500,
	}, { ...clock, fetch() {
		dispatches.push(clock.now())
		if (dispatches.length === 1) return new Promise(resolve => clock.setTimeout(() => resolve({ status: 200, body: { cancel() { return cleanup } } }), 120))
		return new Promise(resolve => clock.setTimeout(() => resolve({ status: 200 }), 50))
	} })
	result.catch(() => {})
	await clock.advanceTo(150)
	assert.deepEqual(dispatches, [0])
	releaseCleanup()
	await clock.flush()
	await clock.advanceTo(200)
	assert.equal(await result, 0.08)
	assert.deepEqual(dispatches, [0, 150])
	assert.equal(clock.pending(), 0)
})

test('native upload warmup cancellation waits for request close', async () => {
	const { EventEmitter } = await import('node:events')
	const { uploadTransport } = await import('../src/upload-transport.js')
	const req = new EventEmitter()
	const res = new EventEmitter()
	req.destroy = res.destroy = () => {}
	res.statusCode = 200
	req.end = () => { req.emit('finish'); req.emit('response', res) }
	const response = await uploadTransport('http://example.invalid', {
		body: new Uint8Array(1), headers: {}, awaitClose: true,
	}, { httpRequest(url, options, callback) {
		req.on('response', callback)
		return req
	} })
	let done = false
	const cleanup = response.body.cancel().then(() => { done = true })
	await Promise.resolve()
	assert.equal(done, false)
	req.emit('close')
	await cleanup
	assert.equal(done, true)
})

test('native upload warmup error waits for request close', async () => {
	const { EventEmitter } = await import('node:events')
	const { uploadTransport } = await import('../src/upload-transport.js')
	const req = new EventEmitter()
	req.destroy = () => {}
	req.end = () => req.emit('error', new Error('fixture reset'))
	let done = false
	const result = uploadTransport('http://example.invalid', {
		body: new Uint8Array(1), headers: {}, awaitClose: true,
	}, { httpRequest: () => req })
	const rejected = assert.rejects(result, /fixture reset/).then(() => { done = true })
	await Promise.resolve()
	assert.equal(done, false)
	req.emit('close')
	await rejected
	assert.equal(done, true)
})
