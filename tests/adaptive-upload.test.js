import { test } from 'node:test'
import assert from 'node:assert/strict'
import { measureAdaptiveUpload } from '../src/adaptive-upload.js'
import { createClock, createTransport } from './fixtures/simulated-network.js'

function setup(scripts, options = {}) {
	const clock = createClock()
	const transport = createTransport(clock, scripts)
	const result = measureAdaptiveUpload('https://example.invalid/upload?token=fixture', {
		durationMs: 2000, ...options,
	}, { ...clock, fetch: transport.fetch })
	result.catch(() => {})
	return { clock, transport, result }
}

test('upload grows by at most twice and clamps to remaining budget', async () => {
	const { clock, transport, result } = setup([{ headersMs: 100 }, { headersMs: 100 }, { headersMs: 100 }], { maxUploadBytes: 1000000 })
	await clock.advanceTo(300)
	assert.equal(await result, 26.67)
	assert.deepEqual(transport.requests.map(r => r.bytes), [262144, 524288, 213568])
	for (const request of transport.requests) {
		assert.equal(request.method, 'POST')
		assert.equal(request.url, 'https://example.invalid/upload?token=fixture')
		assert.equal(request.redirect, 'error')
		assert.equal(request.headers.get('content-type'), 'application/octet-stream')
		assert.equal(request.cancelled, 1)
	}
	transport.assertConsumed()
	transport.assertClean()
})

test('slow acknowledgement halves probe size at most', async () => {
	const { clock, transport, result } = setup([{ headersMs: 1200 }, { headersMs: 100 }], { maxUploadBytes: 393216 })
	await clock.advanceTo(1300)
	assert.equal(await result, 2.42)
	assert.deepEqual(transport.requests.map(r => r.bytes), [262144, 131072])
	transport.assertClean()
})

test('probe cap limits initial and subsequent payloads', async () => {
	const { clock, transport, result } = setup([{ headersMs: 10 }, { headersMs: 10 }, { headersMs: 10 }], { maxUploadBytes: 250, maxUploadProbeBytes: 100 })
	await clock.advanceTo(30)
	assert.equal(await result, 0.07)
	assert.deepEqual(transport.requests.map(r => r.bytes), [100, 100, 50])
	transport.assertClean()
})

test('deadline excludes unacknowledged attempted bytes', async () => {
	const { clock, transport, result } = setup([{ headersMs: 100 }, { headersMs: Infinity }], { durationMs: 250 })
	await clock.advanceTo(250)
	assert.equal(await result, 8.39)
	assert.deepEqual(transport.requests.map(r => r.bytes), [262144, 524288])
	transport.assertClean()
})

test('acknowledgement exactly at deadline is excluded', async () => {
	const { clock, transport, result } = setup([{ headersMs: 250 }], { durationMs: 250 })
	const rejected = assert.rejects(result, { code: 'NETBLIP_NO_SAMPLE', stage: 'upload' })
	await clock.advanceTo(250)
	await rejected
	transport.assertClean()
})

test('late uncooperative response is disposed without changing result', async () => {
	const { clock, transport, result } = setup([{ headersMs: 100 }, { headersMs: 300, ignoreAbort: true }], { durationMs: 250 })
	await clock.advanceTo(250)
	assert.equal(await result, 8.39)
	await clock.advanceTo(400)
	assert.equal(transport.requests[1].cancelled, 1)
	transport.assertClean()
})

for (const script of [{ status: 302 }, { status: 503 }, { error: new Error('transport failure') }]) {
	test('upload rejects entire stage after successful probe followed by ' + (script.status ?? 'transport error'), async () => {
		const { clock, transport, result } = setup([{ headersMs: 10 }, script])
		const rejected = assert.rejects(result, /Upload probe failed|transport failure/)
		await clock.advanceTo(10)
		await rejected
		transport.assertClean()
	})
}

test('external abort takes precedence over planned cancellation', async () => {
	const controller = new AbortController()
	const clock = createClock()
	const result = measureAdaptiveUpload('https://example.invalid', { durationMs: 250, signal: controller.signal }, {
		...clock, fetch(url, options) {
			options.signal.addEventListener('abort', () => controller.abort(), { once: true })
			return new Promise(() => {})
		},
	})
	const rejected = assert.rejects(result, { code: 'NETBLIP_ABORTED', stage: 'upload' })
	await clock.advanceTo(250)
	await rejected
	assert.equal(clock.pending(), 0)
})

test('delayed deadline cannot mask hard timeout', async () => {
	let time = 0
	const timers = new Map()
	const result = measureAdaptiveUpload('https://example.invalid', { durationMs: 250, timeoutMs: 300 }, {
		now: () => time, fetch: () => new Promise(() => {}),
		setTimeout(callback, delay) { timers.set(delay, callback); return delay },
		clearTimeout(id) { timers.delete(id) },
	})
	const rejected = assert.rejects(result, { code: 'NETBLIP_TIMEOUT', stage: 'upload' })
	time = 301
	timers.get(250)()
	await rejected
	assert.equal(timers.size, 0)
})

test('request cap bounds tiny probes', async () => {
	const { clock, transport, result } = setup(Array.from({ length: 128 }, () => ({ headersMs: 1 })), { maxUploadProbeBytes: 1 })
	await clock.advanceTo(128)
	assert.equal(await result, 0.01)
	transport.assertConsumed()
	transport.assertClean()
})

test('zero elapsed acknowledgement is not a valid sample', async () => {
	const { clock, transport, result } = setup([{}], { maxUploadBytes: 1 })
	const rejected = assert.rejects(result, { code: 'NETBLIP_NO_SAMPLE' })
	await clock.advanceTo(0)
	await rejected
	transport.assertClean()
})

test('invalid limits and pre-abort reject before dispatch', async () => {
	const invalid = setup([], { maxUploadProbeBytes: 8388609 })
	await assert.rejects(invalid.result, RangeError)
	invalid.transport.assertClean()
	const controller = new AbortController()
	controller.abort()
	const aborted = setup([], { signal: controller.signal })
	await assert.rejects(aborted.result, { code: 'NETBLIP_ABORTED' })
	aborted.transport.assertClean()
})

test('full payload is randomized and terminal timestamp excludes cleanup', async () => {
	let time = 0
	const result = await measureAdaptiveUpload('https://example.invalid', { maxUploadBytes: 262144 }, {
		now: () => time,
		async fetch(url, { body }) {
			assert.equal(body.byteLength, 262144)
			assert.ok(body.subarray(65536).some(byte => byte !== 0))
			time = 100
			return { status: 204, body: { cancel() { time = 200 } } }
		},
	})
	assert.equal(result, 20.97)
})

test('native upload transport sends full body to a cooperative local endpoint', async () => {
	const { createServer } = await import('node:http')
	const { once } = await import('node:events')
	let received = 0
	const server = createServer((req, res) => {
		req.on('data', chunk => { received += chunk.length })
		req.on('end', () => { res.writeHead(204); res.end() })
	})
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	try {
		const result = await measureAdaptiveUpload('http://127.0.0.1:' + server.address().port, { maxUploadBytes: 262144 })
		assert.ok(Number.isFinite(result))
		assert.equal(received, 262144)
	} finally {
		server.closeAllConnections?.()
		await new Promise(resolve => server.close(resolve))
	}
})

test('native transport rejects response before finish on a real socket with gated body', { timeout: 5000 }, async () => {
	const { createServer, request } = await import('node:http')
	const { once } = await import('node:events')
	const { uploadTransport } = await import('../src/upload-transport.js')
	const server = createServer((req, res) => { res.writeHead(200); res.end('early') })
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(), 3000)
	try {
		await assert.rejects(uploadTransport('http://127.0.0.1:' + server.address().port, {
			body: new Uint8Array(1024), headers: {}, signal: controller.signal,
		}, { httpRequest(url, options, callback) {
			const req = request(url, options, callback)
			// Send headers but deliberately withhold end/body to guarantee event order.
			req.end = () => req.flushHeaders()
			return req
		} }), /before request body completion/)
	} finally {
		clearTimeout(timer)
		controller.abort()
		server.closeAllConnections?.()
		await new Promise(resolve => server.close(resolve))
	}
})

test('external abort after acknowledgement but during cleanup wins', async () => {
	const controller = new AbortController()
	let time = 0
	await assert.rejects(measureAdaptiveUpload('https://example.invalid', { maxUploadBytes: 1, signal: controller.signal }, {
		now: () => time,
		async fetch() {
			time = 10
			return { status: 200, body: { cancel() { controller.abort() } } }
		},
	}), { code: 'NETBLIP_ABORTED' })
})

test('intermediate sizing uses measured rate rather than always doubling', async () => {
	const { clock, transport, result } = setup([{ headersMs: 400 }, { headersMs: 100 }], { maxUploadBytes: 589824 })
	await clock.advanceTo(500)
	assert.equal(await result, 9.44)
	assert.deepEqual(transport.requests.map(r => r.bytes), [262144, 327680])
	transport.assertClean()
})

test('transport deterministically rejects headers before finish and destroys both streams', async () => {
	const { EventEmitter } = await import('node:events')
	const { uploadTransport } = await import('../src/upload-transport.js')
	const req = new EventEmitter()
	const res = new EventEmitter()
	let destroyed = 0
	req.destroy = res.destroy = () => { destroyed++ }
	res.statusCode = 200
	req.end = () => { req.emit('response', res) }
	await assert.rejects(uploadTransport('http://example.invalid', {
		body: new Uint8Array(1), headers: {},
	}, { httpRequest(url, options, callback) {
		req.on('response', callback)
		return req
	} }), /before request body completion/)
	assert.equal(destroyed, 2)
})

test('transport rejects close without headers instead of waiting for deadline', async () => {
	const { EventEmitter } = await import('node:events')
	const { uploadTransport } = await import('../src/upload-transport.js')
	const req = new EventEmitter()
	req.end = () => req.emit('close')
	await assert.rejects(uploadTransport('http://example.invalid', {
		body: new Uint8Array(1), headers: {},
	}, { httpRequest: () => req }), /closed before response/)
})
