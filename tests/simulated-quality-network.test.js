import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createClock } from './fixtures/simulated-network.js'
import { createQualityTransport } from './fixtures/simulated-quality-network.js'

const url = 'https://example.invalid/signed?token=fixture'

function done(network) {
	network.assertNoOverlappingProbes()
	network.assertNoPostStageDispatch()
	network.assertConsumed()
	network.assertClean()
}

test('independent idle and loaded queues share time and isolate bytes', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, {
		download: [{ headersMs: 5, chunks: [{ bytes: 10, delayMs: 5 }, { bytes: 20, delayMs: 50 }] }],
		probe: [{ method: 'HEAD', bodyless: true, headersMs: 2 }, { status: 206, chunks: [{ bytes: 1, delayMs: 8 }] }],
	})
	net.beginPhase('latency')
	const idle = net.probe(url, { method: 'HEAD' })
	await clock.advanceTo(2)
	assert.equal((await idle).body, null)
	net.endPhase()
	net.beginPhase('download')
	const load = net.download(url)
	await clock.advanceTo(7)
	const reader = (await load).body.getReader()
	const first = reader.read()
	await clock.advanceTo(12)
	assert.equal((await first).value.byteLength, 10)
	const second = reader.read()
	const probe = net.probe(url, { headers: { Range: 'bytes=0-0' } })
	await clock.advanceTo(12)
	const probeReader = (await probe).body.getReader()
	const sample = probeReader.read()
	await clock.advanceTo(20)
	assert.equal((await sample).value.byteLength, 1)
	assert.deepEqual(await probeReader.read(), { done: true })
	probeReader.releaseLock()
	await clock.advanceTo(62)
	assert.equal((await second).value.byteLength, 20)
	assert.deepEqual(await reader.read(), { done: true })
	reader.releaseLock()
	net.endPhase()
	assert.deepEqual(net.requests.map(r => [r.lane, r.at, r.drainedAt]), [['probe', 0, 2], ['download', 2, 62], ['probe', 12, 20]])
	assert.deepEqual(net.requests[1].intervals, [{ openedAt: 12, closedAt: 62, reason: 'eof' }])
	assert.deepEqual(net.totals('download'), { requests: 1, attempted: 0, delivered: 30, acknowledged: 0 })
	assert.deepEqual(net.totals('probe'), { requests: 2, attempted: 0, delivered: 1, acknowledged: 0 })
	assert.deepEqual(net.peak, { requests: 2, probe: 1 })
	done(net)
})

test('upload readiness and finish define a window independent of acknowledgement', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, {
		upload: [{ readyMs: 5, finishMs: 40, headersMs: 90, status: 204 }],
		probe: [{ bodyless: true, headersMs: 20 }],
	})
	net.beginPhase('upload')
	const lifecycle = []
	const upload = net.upload(url, { method: 'POST', body: new Uint8Array(256), onLifecycle: event => lifecycle.push([event.type, event.at]) })
	await clock.advanceTo(5)
	const probe = net.probe(url, { method: 'HEAD' })
	await clock.advanceTo(25)
	await probe
	await clock.advanceTo(40)
	assert.deepEqual(net.requests[0].intervals, [{ openedAt: 5, closedAt: 40, reason: 'finish' }])
	assert.equal(net.requests[0].acknowledgedBytes, 0)
	await clock.advanceTo(90)
	await (await upload).body.cancel()
	net.endPhase()
	assert.deepEqual(lifecycle, [['submitted', 0], ['ready', 5], ['finish', 40], ['response', 90], ['close', 90]])
	assert.deepEqual(net.totals('upload'), { requests: 1, attempted: 256, delivered: 0, acknowledged: 256 })
	done(net)
})

test('finish before readiness and request gaps do not invent active upload time', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, { upload: [
		{ readyMs: 10, finishMs: 1, headersMs: 20, status: 204 },
		{ readyMs: 1, finishMs: 3, headersMs: 5, status: 503 },
	] })
	net.beginPhase('upload')
	const first = net.upload(url, { method: 'POST', body: new Uint8Array(10) })
	await clock.advanceTo(20)
	await (await first).body.cancel()
	await clock.advanceTo(30)
	const second = net.upload(url, { method: 'POST', body: new Uint8Array(20) })
	await clock.advanceTo(35)
	await (await second).body.cancel()
	net.endPhase()
	assert.deepEqual(net.requests[0].intervals, [])
	assert.deepEqual(net.requests[1].intervals, [{ openedAt: 31, closedAt: 33, reason: 'finish' }])
	assert.deepEqual(net.totals('upload'), { requests: 2, attempted: 30, delivered: 0, acknowledged: 10 })
	done(net)
})

test('early upload response and abort release timers without acknowledgement', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, { upload: [
		{ readyMs: 1, finishMs: 50, headersMs: 10 },
		{ readyMs: 1, finishMs: Infinity, headersMs: Infinity },
	] })
	net.beginPhase('upload')
	const early = assert.rejects(net.upload(url, { method: 'POST', body: new Uint8Array(10) }), /before request body completion/)
	await clock.advanceTo(10)
	await early
	const controller = new AbortController()
	const reason = new Error('caller abort')
	const stalled = assert.rejects(net.upload(url, { method: 'POST', body: new Uint8Array(20), signal: controller.signal }), error => error === reason)
	clock.setTimeout(() => controller.abort(reason), 5)
	await clock.advanceTo(15)
	await stalled
	net.endPhase()
	assert.deepEqual(net.requests.map(r => r.intervals), [[{ openedAt: 1, closedAt: 10, reason: 'response' }], [{ openedAt: 11, closedAt: 15, reason: 'abort' }]])
	assert.equal(net.totals('upload').acknowledged, 0)
	done(net)
})

test('same-time probe response and load closure are recorded in timer insertion order', async () => {
	for (const probeFirst of [true, false]) {
		const clock = createClock()
		const net = createQualityTransport(clock, {
			download: [{ chunks: [{ bytes: 1 }, { bytes: 2, delayMs: 10 }] }],
			probe: [{ bodyless: true, headersMs: 10 }],
		})
		net.beginPhase('download')
		const load = net.download(url)
		await clock.advanceTo(0)
		const reader = (await load).body.getReader()
		const first = reader.read()
		await clock.advanceTo(0)
		await first
		let probe
		let read
		if (probeFirst) probe = net.probe(url, { method: 'HEAD' })
		read = reader.read().then(async () => { await reader.read(); reader.releaseLock() })
		if (!probeFirst) probe = net.probe(url, { method: 'HEAD' })
		await clock.advanceTo(10)
		await Promise.all([probe, read])
		net.endPhase()
		assert.deepEqual(net.events.filter(e => e.at === 10 && (e.type === 'transfer-close' || (e.type === 'settle' && e.requestId === 2))).map(e => e.type), probeFirst ? ['settle', 'transfer-close'] : ['transfer-close', 'settle'])
		done(net)
	}
})

test('warmup and exhausted/short stages are explicit; fixture adds no probes', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, { download: [
		{ chunks: [{ bytes: 10 }] }, { chunks: [{ bytes: 1 }] },
	] })
	for (const warmup of [true, false]) {
		net.beginPhase('download', { warmup })
		const load = net.download(url)
		await clock.advanceTo(clock.now())
		const reader = (await load).body.getReader()
		const read = reader.read()
		await clock.advanceTo(clock.now())
		await read
		await reader.cancel()
		reader.releaseLock()
		net.endPhase()
	}
	assert.equal(net.totals('probe').requests, 0)
	assert.deepEqual(net.phases.map(p => p.warmup), [true, false])
	assert.equal(net.requests[1].intervals[0].openedAt, net.requests[1].intervals[0].closedAt)
	done(net)
})

test('late probe remains outstanding after abort and blocks clean assertion until disposed', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, { probe: [{ ignoreAbort: true, headersMs: 20 }] })
	net.beginPhase('download')
	const controller = new AbortController()
	const probe = net.probe(url, { signal: controller.signal })
	clock.setTimeout(() => controller.abort(), 5)
	await clock.advanceTo(5)
	net.endPhase()
	assert.throws(() => net.assertClean(), /resources remain active/)
	await clock.advanceTo(20)
	await (await probe).body.cancel()
	assert.equal(net.requests[0].drainedAt, 20)
	done(net)
})

test('stalled read and probe timeout races are observable without wall time', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, {
		download: [{ chunks: [{ bytes: 4 }, { bytes: 1, delayMs: Infinity }] }],
		probe: [{ headersMs: Infinity }],
	})
	net.beginPhase('download')
	const load = net.download(url)
	await clock.advanceTo(0)
	const reader = (await load).body.getReader()
	const first = reader.read()
	await clock.advanceTo(0)
	await first
	const read = assert.rejects(reader.read(), /body cancelled/)
	const controller = new AbortController()
	const reason = new Error('probe timeout')
	const probe = assert.rejects(net.probe(url, { signal: controller.signal }), error => error === reason)
	clock.setTimeout(() => controller.abort(reason), 10)
	await clock.advanceTo(10)
	await probe
	assert.equal(net.requests[0].intervals[0].closedAt, null)
	await reader.cancel()
	await read
	reader.releaseLock()
	net.endPhase()
	done(net)
})

test('lifecycle unsupported and capability loss are independently scriptable', async () => {
	for (const supported of [false, true]) {
		const clock = createClock()
		const net = createQualityTransport(clock, {
			uploadLifecycle: supported,
			upload: [{ readyMs: 1, finishMs: 10, headersMs: 20, ...(supported ? { capabilityLostMs: 5 } : {}) }],
		})
		assert.equal(net.upload.supportsLifecycle, supported)
		net.beginPhase('upload')
		const observed = []
		const upload = net.upload(url, { method: 'POST', body: new Uint8Array(5), onLifecycle: event => observed.push(event.type) })
		await clock.advanceTo(20)
		await (await upload).body.cancel()
		net.endPhase()
		assert.deepEqual(observed, supported ? ['submitted', 'ready', 'capability-lost'] : [])
		assert.deepEqual(net.requests[0].intervals, supported ? [{ openedAt: 1, closedAt: 5, reason: 'capability-lost' }] : [])
		done(net)
	}
})

test('assertions detect overlapping probes, post-phase requests and unused scripts', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, { probe: [{ bodyless: true, headersMs: 10 }, { bodyless: true, headersMs: 5 }, { bodyless: true }] })
	net.beginPhase('latency')
	const first = net.probe(url)
	const second = net.probe(url)
	await clock.advanceTo(10)
	await Promise.all([first, second])
	net.endPhase()
	assert.throws(() => net.assertNoOverlappingProbes(), /overlapping latency probes/)
	assert.throws(() => net.assertConsumed())
	const late = net.probe(url)
	await clock.advanceTo(10)
	await late
	assert.throws(() => net.assertNoPostStageDispatch(), /outside phase/)
	net.assertConsumed()
	net.assertClean()
})

test('phase-bound callbacks detect stale dispatch even at a tied next-stage opening', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, { probe: [{ bodyless: true }] })
	net.beginPhase('download')
	const old = net.bindPhase()
	net.endPhase()
	net.beginPhase('upload')
	const pending = old.probe(url, { method: 'HEAD' })
	await clock.advanceTo(0)
	await pending
	net.endPhase()
	assert.equal(net.requests[0].phaseId, 1)
	assert.equal(net.requests[0].observedPhaseId, 2)
	assert.throws(() => net.assertNoPostStageDispatch(), /originating phase/)
	net.assertConsumed()
	net.assertClean()
})

test('phase close clips outstanding windows and late payload cannot open a new one', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, { download: [
		{ chunks: [{ bytes: 1 }, { bytes: 1, delayMs: 10 }] },
		{ chunks: [{ bytes: 1, delayMs: 10 }] },
	] })
	net.beginPhase('download')
	const load = net.download(url)
	const secondLoad = net.download(url)
	await clock.advanceTo(0)
	const reader = (await load).body.getReader()
	const secondReader = (await secondLoad).body.getReader()
	const first = reader.read()
	await clock.advanceTo(0)
	await first
	const later = reader.read()
	const lateFirst = secondReader.read()
	await clock.advanceTo(5)
	net.endPhase()
	net.beginPhase('upload')
	await clock.advanceTo(10)
	await Promise.all([later, lateFirst])
	await reader.cancel()
	reader.releaseLock()
	await secondReader.cancel()
	secondReader.releaseLock()
	net.endPhase()
	assert.deepEqual(net.requests[0].intervals, [{ openedAt: 0, closedAt: 5, reason: 'phase-close' }])
	assert.deepEqual(net.requests[1].intervals, [])
	done(net)
})

test('probe records abort before headers and body completion separately from drain', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, { probe: [
		{ headersMs: 2, status: 206, chunks: [{ bytes: 1, delayMs: 3 }] },
		{ headersMs: 10, ignoreAbort: true },
	] })
	net.beginPhase('latency')
	const pending = net.probe(url, { headers: { Range: 'bytes=0-0' }, redirect: 'error' })
	await clock.advanceTo(2)
	const reader = (await pending).body.getReader()
	const read = reader.read()
	await clock.advanceTo(5)
	await read
	await reader.read()
	assert.equal(net.requests[0].settledAt, 2)
	assert.equal(net.requests[0].bodyEndedAt, 5)
	assert.equal(net.requests[0].bodyOutcome, 'eof')
	assert.equal(net.requests[0].drainedAt, null)
	assert.equal(net.requests[0].headers.get('range'), 'bytes=0-0')
	assert.equal(net.requests[0].redirect, 'error')
	await clock.advanceTo(6)
	reader.releaseLock()
	assert.equal(net.requests[0].drainedAt, 6)
	const controller = new AbortController()
	const late = net.probe(url, { signal: controller.signal })
	clock.setTimeout(() => controller.abort(), 1)
	await clock.advanceTo(7)
	assert.deepEqual(net.events.filter(e => e.requestId === 2 && e.type === 'abort').map(e => e.at), [7])
	await clock.advanceTo(16)
	await (await late).body.cancel()
	assert.equal(net.requests[1].bodyOutcome, 'cancel')
	net.endPhase()
	done(net)
})

test('upload abort after headers shares one disposal promise with explicit cancellation', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, { upload: [{ readyMs: 1, finishMs: 2, headersMs: 3 }] })
	net.beginPhase('upload')
	const controller = new AbortController()
	const bound = net.bindPhase()
	assert.equal(bound.upload.supportsLifecycle, true)
	const pending = bound.upload(url, { method: 'POST', body: new Uint8Array(8), signal: controller.signal })
	await clock.advanceTo(3)
	const response = await pending
	controller.abort()
	const first = response.body.cancel()
	const second = response.body.cancel()
	assert.equal(first, second)
	await first
	assert.equal(net.requests[0].cancelled, 1)
	assert.equal(net.requests[0].acknowledgedBytes, 8)
	assert.equal(net.requests[0].drainedAt, 3)
	net.endPhase()
	done(net)
})

test('scripted read failure records termination before cancellation and release', async () => {
	const clock = createClock()
	const reason = new Error('scripted read failure')
	const net = createQualityTransport(clock, {
		probe: [{ status: 206, chunks: [{ error: reason, delayMs: 5 }] }],
	})
	net.beginPhase('latency')
	const pending = net.probe(url, { headers: { Range: 'bytes=0-0' } })
	await clock.advanceTo(0)
	const response = await pending
	const reader = response.body.getReader()
	const rejected = assert.rejects(reader.read(), error => error === reason)
	await clock.advanceTo(5)
	await rejected
	const request = net.requests[0]
	assert.equal(request.bodyEndedAt, 5)
	assert.equal(request.bodyOutcome, 'read-error')
	assert.equal(request.drainedAt, null)
	await clock.advanceTo(7)
	reader.releaseLock()
	assert.equal(request.drainedAt, null)
	await clock.advanceTo(10)
	await response.body.cancel()
	assert.equal(request.bodyEndedAt, 5)
	assert.equal(request.bodyOutcome, 'read-error')
	assert.equal(request.drainedAt, 10)
	assert.equal(request.cancelled, 1)
	assert.equal(request.released, 1)
	net.endPhase()
	done(net)
})

test('aborted pending read retains failure time through delayed cleanup', async () => {
	const clock = createClock()
	const reason = new Error('probe aborted')
	const net = createQualityTransport(clock, {
		probe: [{ status: 206, chunks: [{ bytes: 1, delayMs: Infinity }] }],
	})
	net.beginPhase('latency')
	const controller = new AbortController()
	const pending = net.probe(url, { signal: controller.signal })
	await clock.advanceTo(0)
	const reader = (await pending).body.getReader()
	const rejected = assert.rejects(reader.read(), error => error === reason)
	clock.setTimeout(() => controller.abort(reason), 5)
	await clock.advanceTo(5)
	await rejected
	const request = net.requests[0]
	assert.equal(request.bodyEndedAt, 5)
	assert.equal(request.bodyOutcome, 'read-error')
	assert.equal(request.drainedAt, null)
	await clock.advanceTo(10)
	await reader.cancel()
	assert.equal(request.drainedAt, null)
	await clock.advanceTo(12)
	reader.releaseLock()
	assert.equal(request.bodyEndedAt, 5)
	assert.equal(request.bodyOutcome, 'read-error')
	assert.equal(request.drainedAt, 12)
	assert.equal(request.cancelled, 1)
	assert.equal(request.released, 1)
	net.endPhase()
	done(net)
})
