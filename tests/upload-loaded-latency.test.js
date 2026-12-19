import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, getEventListeners } from 'node:events'
import { createClock } from './fixtures/simulated-network.js'
import { createQualityTransport } from './fixtures/simulated-quality-network.js'
import { createLatencyProbeRunner } from '../src/latency-probe.js'
import { measureAdaptiveUpload } from '../src/adaptive-upload.js'
import { uploadTransport } from '../src/upload-transport.js'

const url = 'https://example.invalid/upload?token=fixture'
const ping = 'https://example.invalid/ping'
const head = { bodyless: true, headersMs: 5 }

function setup(uploads, probes, overrides = {}, quality = {}, supported = true) {
	const clock = createClock()
	const net = createQualityTransport(clock, { upload: uploads, probe: probes, uploadLifecycle: supported })
	net.beginPhase('upload')
	const runner = createLatencyProbeRunner({ ...clock, fetch: net.probe })
	const result = measureAdaptiveUpload(url, {
		durationMs: 500, timeoutMs: 2000, maxUploadBytes: 100000, maxUploadProbeBytes: 100000,
		...overrides, loadedLatency: { runner, url: ping, sampleIntervalMs: 100, ...quality },
	}, { ...clock, fetch: net.upload })
	result.catch(() => {})
	return { clock, net, runner, result }
}
function clean({ net, runner }) {
	assert.equal(runner.busy, false)
	net.endPhase()
	net.assertNoOverlappingProbes()
	net.assertNoPostStageDispatch()
	net.assertConsumed()
	net.assertClean()
}
function counts(attempted, successful, failed, discarded, samples, unsupported = false) {
	return { attempted, successful, failed, discarded, samples, unsupported }
}

test('upload sampling excludes connection setup and post-finish acknowledgement wait', async () => {
	const state = setup([{ readyMs: 20, finishMs: 250, headersMs: 400 }], [head, head, head])
	await state.clock.advanceTo(400)
	assert.deepEqual(await state.result, { mbps: 2, loaded: counts(3, 3, 0, 0, [5, 5, 5]) })
	assert.deepEqual(state.net.requests.filter(r => r.lane === 'probe').map(r => r.at), [20, 120, 220])
	assert.deepEqual(state.net.totals('upload'), { requests: 1, attempted: 100000, delivered: 0, acknowledged: 100000 })
	clean(state)
})

test('finish before socket readiness produces no eligible sample', async () => {
	const state = setup([{ readyMs: 20, finishMs: 5, headersMs: 100 }], [])
	await state.clock.advanceTo(100)
	assert.deepEqual(await state.result, { mbps: 8, loaded: counts(0, 0, 0, 0, []) })
	clean(state)
})

test('finish tied with probe completion discards that observation', async () => {
	const state = setup([{ readyMs: 10, finishMs: 50, headersMs: 100 }], [{ bodyless: true, headersMs: 40 }])
	await state.clock.advanceTo(100)
	assert.deepEqual((await state.result).loaded, counts(1, 0, 0, 1, []))
	clean(state)
})

test('warmup and post-finish gaps preserve stage-wide cadence and byte accounting', async () => {
	const state = setup([
		{ readyMs: 5, finishMs: 10, headersMs: Infinity },
		{ readyMs: 10, finishMs: 130, headersMs: 200 },
		{ readyMs: 20, finishMs: 30, headersMs: 100 },
	], [head, head, head], { warmupDurationMs: 20, maxUploadBytes: 300000 })
	await state.clock.advanceTo(320)
	assert.deepEqual(await state.result, { mbps: 5.33, loaded: counts(3, 3, 0, 0, [5, 5, 5]) })
	assert.deepEqual(state.net.requests.filter(r => r.lane === 'probe').map(r => r.at), [30, 130, 240])
	assert.equal(state.net.totals('upload').attempted, 300000)
	clean(state)
})

test('unsupported transport preserves acknowledged speed without dispatching probes', async () => {
	const state = setup([{ readyMs: 10, finishMs: 50, headersMs: 100 }], [], {}, {}, false)
	await state.clock.advanceTo(100)
	assert.deepEqual(await state.result, { mbps: 8, loaded: counts(0, 0, 0, 0, [], true) })
	clean(state)
})

test('capability loss invalidates successes, retains definitive failures and cancels active probe', async () => {
	const state = setup([{ readyMs: 10, finishMs: 400, headersMs: 450, capabilityLostMs: 260 }], [
		head, { status: 503, bodyless: true, headersMs: 5 }, { headersMs: Infinity },
	])
	await state.clock.advanceTo(450)
	assert.deepEqual(await state.result, { mbps: 1.78, loaded: counts(3, 0, 1, 2, [], true) })
	clean(state)
})

test('early acknowledgement preserves native-style rejection and cancels sampling', async () => {
	const state = setup([{ readyMs: 10, finishMs: 100, headersMs: 30 }], [{ headersMs: Infinity }])
	const rejected = assert.rejects(state.result, /before request body completion/)
	await state.clock.advanceTo(30)
	await rejected
	clean(state)
})

test('failed acknowledgement retains throughput error', async () => {
	const state = setup([{ readyMs: 10, finishMs: 30, headersMs: 50, status: 503 }], [head])
	const rejected = assert.rejects(state.result, /Upload probe failed: 503/)
	await state.clock.advanceTo(50)
	await rejected
	clean(state)
})

test('stalled acknowledgement excludes attempted bytes and stops probe at finish', async () => {
	const state = setup([
		{ readyMs: 5, finishMs: 10, headersMs: 20 },
		{ readyMs: 10, finishMs: 40, headersMs: Infinity },
	], [head], { durationMs: 250, maxUploadBytes: 200000 }, { sampleIntervalMs: 100 })
	await state.clock.advanceTo(250)
	assert.deepEqual(await state.result, { mbps: 3.2, loaded: counts(1, 0, 0, 1, []) })
	assert.equal(state.net.totals('upload').attempted, 200000)
	assert.equal(state.net.totals('upload').acknowledged, 100000)
	clean(state)
})

test('stalled write with no acknowledgement rejects no-sample and drains probes', async () => {
	const state = setup([{ readyMs: 10, finishMs: Infinity, headersMs: Infinity }], [head, head, { headersMs: Infinity }], { durationMs: 250 })
	const rejected = assert.rejects(state.result, { code: 'NETBLIP_NO_SAMPLE', stage: 'upload' })
	await state.clock.advanceTo(250)
	await rejected
	clean(state)
})

test('late probe cleanup does not delay acknowledged upload', async () => {
	const state = setup([{ readyMs: 10, finishMs: 30, headersMs: 50 }], [{ headersMs: 200, ignoreAbort: true }])
	await state.clock.advanceTo(50)
	const measured = await state.result
	assert.deepEqual(measured, { mbps: 16, loaded: counts(1, 0, 0, 1, []) })
	assert.equal(state.runner.busy, true)
	await state.clock.advanceTo(210)
	assert.deepEqual(measured.loaded, counts(1, 0, 0, 1, []))
	clean(state)
})

test('caller abort wins during active upload write and removes listeners', async () => {
	const controller = new AbortController()
	const state = setup([{ readyMs: 10, finishMs: Infinity, headersMs: Infinity }], [{ headersMs: Infinity }], { signal: controller.signal })
	const rejected = assert.rejects(state.result, { code: 'NETBLIP_ABORTED', stage: 'upload' })
	state.clock.setTimeout(() => controller.abort(), 50)
	await state.clock.advanceTo(50)
	await rejected
	assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
	clean(state)
})

test('quality-disabled upload passes no lifecycle callback and keeps scalar speed', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, { upload: [{ readyMs: 10, finishMs: 50, headersMs: 100 }] })
	net.beginPhase('upload')
	function transport(target, options) {
		assert.equal(Object.hasOwn(options, 'onLifecycle'), false)
		return net.upload(target, options)
	}
	transport.supportsLifecycle = true
	const result = measureAdaptiveUpload(url, { maxUploadBytes: 100000 }, { ...clock, fetch: transport })
	await clock.advanceTo(100)
	assert.equal(await result, 8)
	assert.equal(net.totals('upload').acknowledged, 100000)
	net.endPhase()
	net.assertConsumed()
	net.assertClean()
})

test('native lifecycle observes HTTP connect and TLS secureConnect without delaying writes', async () => {
	for (const tls of [false, true]) {
		const req = new EventEmitter()
		const socket = new EventEmitter()
		socket.connecting = true
		socket.encrypted = tls
		socket.authorized = false
		let sent
		let respond
		req.end = body => { sent = body }
		req.destroy = () => req.emit('close')
		const response = new EventEmitter()
		response.statusCode = 204
		response.destroy = () => {}
		const controller = new AbortController()
		const events = []
		const body = new Uint8Array(8)
		const request = (target, options, callback) => { respond = callback; return req }
		const pending = uploadTransport(tls ? 'https://example.invalid' : 'http://example.invalid', {
			body, headers: {}, signal: controller.signal, awaitClose: true,
			onLifecycle: event => events.push(event.type),
		}, { httpRequest: request, httpsRequest: request })
		assert.equal(sent, body)
		req.emit('socket', socket)
		socket.connecting = false
		socket.emit('connect')
		if (tls) {
			assert.deepEqual(events, ['submitted'])
			socket.emit('secureConnect')
		}
		assert.deepEqual(events, ['submitted', 'ready'])
		req.emit('finish')
		assert.equal(socket.listenerCount('connect'), 0)
		assert.equal(socket.listenerCount('secureConnect'), 0)
		assert.equal(socket.listenerCount('error'), 0)
		assert.equal(socket.listenerCount('close'), 0)
		respond(response)
		await (await pending).body.cancel()
		assert.deepEqual(events, ['submitted', 'ready', 'finish', 'response'])
		assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
	}
})

test('missing submission on a stalled later upload marks the phase unsupported', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, {
		upload: [{ readyMs: 10, finishMs: 40, headersMs: 60 }, { headersMs: Infinity }],
		probe: [head],
	})
	net.beginPhase('upload')
	const runner = createLatencyProbeRunner({ ...clock, fetch: net.probe })
	let calls = 0
	function transport(target, options) {
		if (++calls === 2) {
			const { onLifecycle, ...rest } = options
			return net.upload(target, rest)
		}
		return net.upload(target, options)
	}
	transport.supportsLifecycle = true
	const result = measureAdaptiveUpload(url, {
		durationMs: 250, maxUploadBytes: 200000, maxUploadProbeBytes: 100000,
		loadedLatency: { runner, url: ping, sampleIntervalMs: 100 },
	}, { ...clock, fetch: transport })
	await clock.advanceTo(250)
	assert.deepEqual(await result, { mbps: 3.2, loaded: counts(1, 0, 0, 1, [], true) })
	assert.equal(net.totals('upload').acknowledged, 100000)
	clean({ net, runner })
})

test('missing finish invalidates observations in the uncertain upload interval', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, {
		upload: [{ readyMs: 10, finishMs: 40, headersMs: 150 }],
		probe: [head, { status: 503, bodyless: true, headersMs: 5 }],
	})
	net.beginPhase('upload')
	const runner = createLatencyProbeRunner({ ...clock, fetch: net.probe })
	function transport(target, options) {
		return net.upload(target, { ...options, onLifecycle(event) {
			if (event.type !== 'finish') options.onLifecycle(event)
		} })
	}
	transport.supportsLifecycle = true
	const result = measureAdaptiveUpload(url, {
		durationMs: 250, maxUploadBytes: 100000,
		loadedLatency: { runner, url: ping, sampleIntervalMs: 100 },
	}, { ...clock, fetch: transport })
	await clock.advanceTo(150)
	assert.deepEqual(await result, { mbps: 5.33, loaded: counts(2, 0, 0, 2, [], true) })
	clean({ net, runner })
})

test('missing response lifecycle on acknowledged request invalidates successful observations', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, {
		upload: [{ readyMs: 10, finishMs: 40, headersMs: 100 }],
		probe: [head],
	})
	net.beginPhase('upload')
	const runner = createLatencyProbeRunner({ ...clock, fetch: net.probe })
	function transport(target, options) {
		return net.upload(target, { ...options, onLifecycle(event) {
			if (event.type !== 'response') options.onLifecycle(event)
		} })
	}
	transport.supportsLifecycle = true
	const result = measureAdaptiveUpload(url, {
		durationMs: 250, maxUploadBytes: 100000,
		loadedLatency: { runner, url: ping, sampleIntervalMs: 100 },
	}, { ...clock, fetch: transport })
	await clock.advanceTo(100)
	assert.deepEqual(await result, { mbps: 8, loaded: counts(1, 0, 0, 1, [], true) })
	clean({ net, runner })
})

test('native opt-in synchronous write failure destroys request and detaches observers', async () => {
	const req = new EventEmitter()
	const socket = new EventEmitter()
	socket.connecting = true
	const controller = new AbortController()
	const reason = new Error('write failed')
	const events = []
	let destroyed = 0
	req.end = () => { req.emit('socket', socket); throw reason }
	req.destroy = () => { destroyed++; req.emit('close') }
	await assert.rejects(uploadTransport('http://example.invalid', {
		body: new Uint8Array(8), headers: {}, signal: controller.signal,
		onLifecycle: event => events.push(event.type),
	}, { httpRequest: () => req }), error => error === reason)
	assert.equal(destroyed, 1)
	assert.deepEqual(events, ['error'])
	assert.equal(req.listenerCount('socket'), 0)
	for (const event of ['connect', 'close', 'error']) assert.equal(socket.listenerCount(event), 0)
	assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
})

test('native malformed socket capability is terminal and removes readiness listeners', async () => {
	const req = new EventEmitter()
	const controller = new AbortController()
	const events = []
	let respond
	req.end = () => {}
	req.destroy = () => req.emit('close')
	const result = uploadTransport('https://example.invalid', {
		body: new Uint8Array(8), headers: {}, signal: controller.signal, awaitClose: true,
		onLifecycle: event => events.push(event.type),
	}, { httpsRequest(target, options, callback) { respond = callback; return req } })
	req.emit('socket', new EventEmitter())
	req.emit('finish')
	const response = new EventEmitter()
	response.statusCode = 204
	response.destroy = () => {}
	respond(response)
	await (await result).body.cancel()
	assert.deepEqual(events, ['submitted', 'capability-lost'])
	assert.equal(req.listenerCount('socket'), 0)
	assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
})
