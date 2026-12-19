import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { createClock } from './fixtures/simulated-network.js'
import { createQualityTransport } from './fixtures/simulated-quality-network.js'
import { latencyProbeMethod, legacyLatencyProbe, legacyLatencySummary, createLatencyProbeRunner, collectQualityIdle } from '../src/latency-probe.js'

const head = 'https://example.invalid/ping'
const cdn = 'https://a.nflxvideo.net/file?sig=abc%2Fdef&token=fixture'
const rangeHeaders = { 'content-range': 'bytes 0-0/100', 'content-length': '1' }

function setup(scripts) {
	const clock = createClock()
	const net = createQualityTransport(clock, { probe: scripts })
	net.beginPhase('latency')
	const runner = createLatencyProbeRunner({ ...clock, fetch: net.bindPhase().probe })
	return { clock, net, runner }
}
function clean(net, runner) {
	assert.equal(runner.busy, false)
	net.endPhase()
	net.assertNoOverlappingProbes()
	net.assertNoPostStageDispatch()
	net.assertConsumed()
	net.assertClean()
}

test('selects the exact CDN hostname boundary without rewriting signed URLs', () => {
	assert.equal(latencyProbeMethod(cdn), 'range')
	assert.equal(latencyProbeMethod('https://nflxvideo.net/a'), 'range')
	for (const url of [head, 'https://notnflxvideo.net/a', 'https://nflxvideo.net.example/a', 'invalid']) {
		assert.equal(latencyProbeMethod(url), 'head')
	}
})

test('legacy probe options retain redirects and one-byte mock compatibility', async () => {
	const calls = []
	const signal = new AbortController().signal
	const transport = async (url, options) => {
		calls.push({ url, options })
		return { ok: true, status: 206, arrayBuffer: async () => new Uint8Array(1).buffer }
	}
	await legacyLatencyProbe(cdn, 'range', signal, transport)
	await legacyLatencyProbe(head, 'head', signal, transport)
	assert.deepEqual(calls, [
		{ url: cdn, options: { method: 'GET', headers: { Range: 'bytes=0-0' }, cache: 'no-store', signal } },
		{ url: head, options: { method: 'HEAD', cache: 'no-store', signal } },
	])
	assert.deepEqual(legacyLatencySummary([10.4, 20.2, 30.6]), { avg: 20, min: 10, max: 31, jitter: 7 })
	assert.throws(() => legacyLatencySummary([]), /All latency probes failed/)
})

test('strict HEAD retains fractional timing and removes its parent listener', async () => {
	const { clock, net, runner } = setup([{ method: 'HEAD', bodyless: true, headersMs: 2.75 }])
	const controller = new AbortController()
	const handle = runner.start(head, { signal: controller.signal, deadlineMs: 10 })
	assert.equal(runner.busy, true)
	await clock.advanceTo(2.75)
	assert.deepEqual(await handle.result, { status: 'success', method: 'head', startedAt: 0, endedAt: 2.75, deadlineMs: 10, elapsedMs: 2.75 })
	assert.equal(await handle.drained, true)
	assert.equal(net.requests[0].redirect, 'error')
	assert.equal(net.requests[0].attemptedBytes, 0)
	assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
	clean(net, runner)
})

test('strict range times validated byte and EOF and preserves the signed URL', async () => {
	const { clock, net, runner } = setup([{ url: cdn, method: 'GET', status: 206, headers: rangeHeaders, headersMs: 2, chunks: [{ bytes: 1, delayMs: 3.5 }] }])
	const handle = runner.start(cdn, { deadlineMs: 20 })
	await clock.advanceTo(5.5)
	assert.equal((await handle.result).elapsedMs, 5.5)
	assert.equal(await handle.drained, true)
	const request = net.requests[0]
	assert.equal(request.url, cdn)
	assert.equal(request.headers.get('range'), 'bytes=0-0')
	assert.equal(request.headers.get('accept-encoding'), 'identity')
	assert.equal(request.deliveredBytes, 1)
	assert.equal(request.released, 1)
	assert.equal(request.cancelled, 0)
	clean(net, runner)
})

test('strict range rejects invalid status, metadata and encoding before reading', async () => {
	for (const script of [
		{ status: 200, headers: rangeHeaders },
		{ status: 206, headers: { 'content-range': 'bytes 1-1/100' } },
		{ status: 206, headers: { ...rangeHeaders, 'content-length': '2' } },
		{ status: 206, headers: { ...rangeHeaders, 'content-encoding': 'gzip' } },
		{ status: 302, headers: rangeHeaders },
		{ status: 206, headers: {} },
	]) {
		const { clock, net, runner } = setup([{ ...script, chunks: [{ bytes: 100, delayMs: Infinity }] }])
		const handle = runner.start(cdn, { deadlineMs: 10 })
		await clock.advanceTo(0)
		assert.equal((await handle.result).status, 'failed')
		assert.equal(await handle.drained, true)
		assert.equal(net.requests[0].deliveredBytes, 0)
		assert.equal(net.requests[0].cancelled, 1)
		clean(net, runner)
	}
})

test('strict range rejects empty, oversized and extra chunks without buffering', async () => {
	for (const chunks of [[], [{ bytes: 2 }], [{ bytes: 1 }, { bytes: 1 }]]) {
		const { clock, net, runner } = setup([{ status: 206, headers: rangeHeaders, chunks }])
		const handle = runner.start(cdn, { deadlineMs: 10 })
		await clock.advanceTo(0)
		assert.equal((await handle.result).status, 'failed')
		assert.equal(await handle.drained, true)
		assert.equal(net.requests[0].cancelled, 1)
		assert.equal(net.requests[0].released, 1)
		clean(net, runner)
	}
})

test('HEAD discards unexpected body and rejects non-2xx', async () => {
	for (const status of [204, 503]) {
		const { clock, net, runner } = setup([{ status, chunks: [{ bytes: 99, delayMs: Infinity }] }])
		const handle = runner.start(head, { deadlineMs: 10 })
		await clock.advanceTo(0)
		assert.equal((await handle.result).status, status === 204 ? 'success' : 'failed')
		assert.equal(await handle.drained, true)
		assert.equal(net.requests[0].cancelled, 1)
		assert.equal(net.requests[0].deliveredBytes, 0)
		clean(net, runner)
	}
})

test('stalled range after one byte times out and releases its reader', async () => {
	const { clock, net, runner } = setup([{ status: 206, headers: rangeHeaders, chunks: [{ bytes: 1 }, { bytes: 0, delayMs: Infinity }] }])
	const handle = runner.start(cdn, { deadlineMs: 5 })
	await clock.advanceTo(5)
	assert.equal((await handle.result).status, 'timeout')
	assert.equal(await handle.drained, true)
	assert.equal(net.requests[0].deliveredBytes, 1)
	assert.equal(net.requests[0].cancelled, 1)
	assert.equal(net.requests[0].released, 1)
	clean(net, runner)
})

test('late headers retain the guard after timeout until disposal', async () => {
	const { clock, net, runner } = setup([{ headersMs: 20, ignoreAbort: true }, { bodyless: true }])
	const first = runner.start(head, { deadlineMs: 5 })
	await clock.advanceTo(5)
	assert.equal((await first.result).status, 'timeout')
	assert.equal(runner.busy, true)
	assert.equal(runner.start(head, { deadlineMs: 30 }), null)
	assert.equal(clock.pending(), 1)
	await clock.advanceTo(20)
	assert.equal(await first.drained, true)
	assert.equal(net.requests[0].cancelled, 1)
	const second = runner.start(head, { deadlineMs: 30 })
	await clock.advanceTo(20)
	assert.equal((await second.result).status, 'success')
	assert.equal(await second.drained, true)
	clean(net, runner)
})

test('parent abort is observable before deadline without waiting for late headers', async () => {
	const { clock, net, runner } = setup([{ headersMs: 20, ignoreAbort: true }])
	const controller = new AbortController()
	const handle = runner.start(head, { signal: controller.signal, deadlineMs: 10 })
	clock.setTimeout(() => controller.abort(), 3)
	await clock.advanceTo(3)
	assert.equal((await handle.result).status, 'cancelled')
	assert.equal(runner.busy, true)
	assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
	await clock.advanceTo(20)
	assert.equal(await handle.drained, true)
	clean(net, runner)
})

test('completion at the absolute deadline cannot succeed', async () => {
	const clock = createClock()
	let complete
	// Register the completion timer first to exercise the opposite callback order.
	const response = new Promise(resolve => { complete = resolve })
	clock.setTimeout(() => complete({ status: 200, body: null }), 5)
	const runner = createLatencyProbeRunner({ ...clock, fetch: () => response })
	const handle = runner.start(head, { deadlineMs: 5 })
	await clock.advanceTo(5)
	assert.equal((await handle.result).status, 'timeout')
	assert.equal(await handle.drained, true)
	assert.equal(clock.pending(), 0)
	assert.equal(runner.busy, false)
})

test('pre-aborted, expired and overlapping starts do not dispatch', async () => {
	const { clock, net, runner } = setup([{ bodyless: true, headersMs: 1 }])
	const controller = new AbortController()
	controller.abort()
	assert.equal(runner.start(head, { signal: controller.signal, deadlineMs: 10 }), null)
	assert.equal(runner.start(head, { deadlineMs: 0 }), null)
	assert.throws(() => runner.start(head, { deadlineMs: Infinity }), /Invalid probe deadline/)
	const handle = runner.start(head, { deadlineMs: 10 })
	assert.equal(runner.start(head, { deadlineMs: 10 }), null)
	await clock.advanceTo(1)
	assert.equal((await handle.result).status, 'success')
	await handle.drained
	clean(net, runner)
})

test('noncooperative read remains guarded until read and cancellation settle', async () => {
	const clock = createClock()
	let releaseRead
	let releaseCancel
	let released = 0
	let cancelled = 0
	const read = new Promise(resolve => { releaseRead = resolve })
	const cancellation = new Promise(resolve => { releaseCancel = resolve })
	const runner = createLatencyProbeRunner({
		...clock,
		fetch: async () => ({
			status: 206, headers: new Headers(rangeHeaders),
			body: { getReader: () => ({
				read: () => read, cancel: () => { cancelled++; return cancellation },
				releaseLock: () => { released++ },
			}) },
		}),
	})
	const handle = runner.start(cdn, { deadlineMs: 5 })
	await clock.advanceTo(5)
	assert.equal((await handle.result).status, 'timeout')
	assert.equal(cancelled, 1)
	assert.equal(released, 0)
	assert.equal(runner.busy, true)
	releaseRead({ done: false, value: new Uint8Array(1) })
	await clock.flush()
	assert.equal(released, 0)
	releaseCancel()
	assert.equal(await handle.drained, true)
	assert.equal(released, 1)
	assert.equal(cancelled, 1)
	assert.equal(runner.busy, false)
	assert.equal(clock.pending(), 0)
})

test('failed cleanup cannot be mistaken for a drained probe', async () => {
	const clock = createClock()
	const runner = createLatencyProbeRunner({
		...clock, fetch: async () => ({ status: 200, body: { cancel: async () => { throw new Error('cleanup failed') } } }),
	})
	const handle = runner.start(head, { deadlineMs: 10 })
	assert.equal((await handle.result).status, 'success')
	assert.equal(await handle.drained, false)
	assert.equal(runner.busy, true)
	assert.equal(runner.start(head, { deadlineMs: 10 }), null)
	assert.equal(clock.pending(), 0)
})

test('idle collector uses raw successes and existing rounded statistics', async () => {
	const { clock, net, runner } = setup([
		{ bodyless: true, headersMs: 1.25 },
		{ error: new Error('network down'), headersMs: 1 },
		{ bodyless: true, headersMs: 2.5 },
		{ bodyless: true, headersMs: 3.75 },
	])
	const result = collectQualityIdle(head, 4, { runner, timeoutMs: 50, probeTimeoutMs: 10 })
	await clock.advanceTo(10)
	const measured = await result
	assert.deepEqual(measured.samples, [1.25, 2.5, 3.75])
	assert.deepEqual(measured.outcomes.map(o => o.status), ['success', 'failed', 'success', 'success'])
	assert.deepEqual(measured.latency, { avg: 3, min: 1, max: 4, jitter: 1 })
	clean(net, runner)
})

test('idle collector stops safely when a timed-out attempt cannot drain', async () => {
	for (const successes of [0, 1, 3]) {
		const { clock, net, runner } = setup([
			...Array.from({ length: successes }, () => ({ bodyless: true, headersMs: 1 })),
			{ headersMs: 20, ignoreAbort: true },
		])
		const result = collectQualityIdle(head, 5, { runner, timeoutMs: 50, probeTimeoutMs: 5 })
		const rejected = successes === 0 ? assert.rejects(result, /All latency probes failed/) : null
		await clock.advanceTo(successes + 5)
		if (rejected) await rejected
		else {
			const measured = await result
			assert.equal(measured.samples.length, successes)
			assert.equal(measured.outcomes.length, successes + 1)
			assert.equal(measured.outcomes.at(-1).status, 'timeout')
		}
		assert.equal(runner.busy, true)
		await clock.advanceTo(successes + 20)
		clean(net, runner)
	}
})

test('idle hard timeout and parent abort preserve stage codes and precedence', async () => {
	for (const abort of [false, true]) {
		const { clock, net, runner } = setup([{ headersMs: Infinity }])
		const controller = new AbortController()
		const reason = new Error('caller stopped')
		// Register caller abort first when the hard timeout is tied.
		if (abort) clock.setTimeout(() => controller.abort(reason), 5)
		const rejected = assert.rejects(collectQualityIdle(head, 5, { runner, signal: controller.signal, timeoutMs: 5, probeTimeoutMs: 10 }), error =>
			error.code === (abort ? 'NETBLIP_ABORTED' : 'NETBLIP_TIMEOUT') &&
			error.stage === 'latency' && (abort ? error.cause === reason : error.timeoutMs === 5))
		await clock.advanceTo(5)
		await rejected
		clean(net, runner)
	}
})

test('early timer wakeup does not shorten a fractional monotonic deadline', async () => {
	const clock = createClock()
	const net = createQualityTransport(clock, { probe: [{ bodyless: true, headersMs: 5.5 }] })
	net.beginPhase('latency')
	let first = true
	const runner = createLatencyProbeRunner({
		...clock, fetch: net.bindPhase().probe,
		setTimeout(callback, delay) {
			const adjusted = first ? delay - 2 : delay
			first = false
			return clock.setTimeout(callback, adjusted)
		},
	})
	const handle = runner.start(head, { deadlineMs: 5.75 })
	await clock.advanceTo(4)
	assert.equal(runner.busy, true)
	await clock.advanceTo(5.5)
	assert.equal((await handle.result).elapsedMs, 5.5)
	assert.equal(await handle.drained, true)
	clean(net, runner)
})

test('deadline crossed during setup does not dispatch or retain resources', () => {
	const clock = createClock()
	const controller = new AbortController()
	let reads = 0
	let dispatches = 0
	const runner = createLatencyProbeRunner({
		...clock,
		now: () => reads++ < 2 ? 0 : 5,
		fetch: () => { dispatches++; assert.fail('expired dispatch') },
	})
	assert.equal(runner.start(head, { signal: controller.signal, deadlineMs: 5 }), null)
	assert.equal(dispatches, 0)
	assert.equal(runner.busy, false)
	assert.equal(clock.pending(), 0)
	assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
})

test('unexpected HEAD body is cancelled and child aborted without changing success', async () => {
	const clock = createClock()
	let child
	let cancelled = 0
	let finishCancel
	const cancellation = new Promise(resolve => { finishCancel = resolve })
	const runner = createLatencyProbeRunner({
		...clock,
		fetch: async (url, options) => {
			child = options.signal
			return { status: 200, body: { cancel: () => { cancelled++; return cancellation } } }
		},
	})
	const handle = runner.start(head, { deadlineMs: 10 })
	assert.equal((await handle.result).status, 'success')
	await clock.flush()
	assert.equal(child.aborted, true)
	assert.equal(cancelled, 1)
	assert.equal(runner.busy, true)
	assert.equal(runner.start(head, { deadlineMs: 10 }), null)
	assert.equal(clock.pending(), 0)
	finishCancel()
	assert.equal(await handle.drained, true)
	assert.equal(runner.busy, false)
})

test('malformed injected range chunks cannot satisfy the byte cap', async () => {
	const clock = createClock()
	let cancelled = 0
	let released = 0
	const runner = createLatencyProbeRunner({
		...clock,
		fetch: async () => ({
			status: 206, headers: new Headers(rangeHeaders),
			body: { getReader: () => ({
				read: async () => ({ done: false, value: { byteLength: 1 } }),
				cancel: async () => { cancelled++ },
				releaseLock: () => { released++ },
			}) },
		}),
	})
	const handle = runner.start(cdn, { deadlineMs: 10 })
	assert.equal((await handle.result).status, 'failed')
	assert.equal(await handle.drained, true)
	assert.equal(cancelled, 1)
	assert.equal(released, 1)
	assert.equal(clock.pending(), 0)
})
