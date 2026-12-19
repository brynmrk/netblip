import assert from 'node:assert/strict'
import { createTransport } from './simulated-network.js'

// Test-only orchestration: independent request queues, one shared virtual clock.
// Observes lifecycle and dispatches; does not implement the quality sampler.
export function createQualityTransport(clock, scripts = {}) {
	const queues = {
		download: scripts.download ?? [],
		upload: scripts.upload ?? [],
		probe: scripts.probe ?? [],
	}
	const lanes = Object.fromEntries(Object.entries(queues).map(([lane, queue]) => [lane, createTransport(clock, queue)]))
	const requests = []
	const events = []
	const phases = []
	const outstanding = new Set()
	const peak = { requests: 0, probe: 0 }
	let phase = null

	function emit(type, request, details = {}) {
		events.push({ type, at: clock.now(), requestId: request?.id ?? null, ...details })
	}
	function beginPhase(stage, { warmup = false } = {}) {
		assert.ok(!phase, 'phase already active')
		assert.ok(['latency', 'download', 'upload'].includes(stage), 'unknown stage')
		assert.ok(stage !== 'latency' || !warmup, 'idle cannot be warmup')
		phase = { id: phases.length + 1, stage, warmup, openedAt: clock.now(), closedAt: null }
		phases.push(phase)
		emit('phase-open', null, { phaseId: phase.id })
		return phase.id
	}
	function endPhase() {
		assert.ok(phase, 'no active phase')
		phase.closedAt = clock.now()
		for (const request of outstanding) {
			if (request.phaseId === phase.id) close(request, 'phase-close')
		}
		emit('phase-close', null, { phaseId: phase.id })
		phase = null
	}
	function start(lane, url, options, expectedPhaseId = phase?.id ?? null) {
		const index = requests.filter(request => request.lane === lane).length
		const script = queues[lane][index]
		assert.ok(script, 'unexpected ' + lane + ' request: ' + url)
		const request = {
			id: requests.length + 1, lane, phaseId: expectedPhaseId, observedPhaseId: phase?.id ?? null,
			url: String(url), method: options.method ?? 'GET', at: clock.now(),
			headers: new Headers(options.headers), redirect: options.redirect,
			attemptedBytes: options.body?.byteLength ?? 0, deliveredBytes: 0,
			acknowledgedBytes: 0, settledAt: null, bodyEndedAt: null, bodyOutcome: null, drainedAt: null,
			cancelled: 0, released: 0, intervals: [], interval: null,
		}
		requests.push(request)
		outstanding.add(request)
		peak.requests = Math.max(peak.requests, outstanding.size)
		peak.probe = Math.max(peak.probe, [...outstanding].filter(item => item.lane === 'probe').length)
		emit('dispatch', request)
		return { request, script }
	}
	function settle(request, outcome) {
		assert.equal(request.settledAt, null, 'duplicate response settlement')
		request.settledAt = clock.now()
		emit('settle', request, { outcome })
	}
	function open(request) {
		if (request.interval || !phase || request.phaseId !== phase.id || request.observedPhaseId !== phase.id) return
		const interval = { openedAt: clock.now(), closedAt: null, reason: null }
		request.intervals.push(interval)
		request.interval = interval
		emit('transfer-open', request)
	}
	function close(request, reason) {
		if (!request.interval) return
		request.interval.closedAt = clock.now()
		request.interval.reason = reason
		request.interval = null
		emit('transfer-close', request, { reason })
	}
	function drain(request) {
		if (request.drainedAt !== null) return
		close(request, 'drain')
		request.drainedAt = clock.now()
		outstanding.delete(request)
		emit('drain', request)
	}

	async function fetchBody(lane, url, options = {}, phaseId) {
		const { request } = start(lane, url, options, phaseId)
		function abort() {
			emit('abort', request)
			close(request, 'abort')
		}
		function detachAbort() { options.signal?.removeEventListener('abort', abort) }
		if (options.signal?.aborted) abort()
		else options.signal?.addEventListener('abort', abort, { once: true })
		let response
		try {
			response = await lanes[lane].fetch(url, options)
		} catch (error) {
			settle(request, 'rejected')
			detachAbort()
			drain(request)
			throw error
		}
		settle(request, 'headers')
		emit('headers', request, { status: response.status })
		if (!response.body) {
			request.bodyEndedAt = clock.now()
			request.bodyOutcome = 'bodyless'
			detachAbort()
			drain(request)
			return response
		}
		let ended = false
		let locked = false
		let seenPayload = false
		function recordBodyEnd(reason) {
			if (request.bodyEndedAt !== null) return
			request.bodyEndedAt = clock.now()
			request.bodyOutcome = reason
		}
		function finish(reason) {
			if (!ended) {
				ended = true
				recordBodyEnd(reason)
				close(request, reason)
				detachAbort()
			}
			if (!locked) drain(request)
		}
		async function cancel(target) {
			request.cancelled++
			emit('cancel', request)
			await target.cancel()
			finish('cancel')
		}
		return {
			...response,
			body: {
				cancel: () => cancel(response.body),
				getReader() {
					assert.ok(!ended, 'response body already ended')
					const reader = response.body.getReader()
					locked = true
					return {
						async read() {
							try {
								const chunk = await reader.read()
								if (chunk.done) {
									emit('eof', request)
									finish('eof')
								} else {
									request.deliveredBytes += chunk.value.byteLength
									emit('chunk', request, { bytes: chunk.value.byteLength })
									// Observed payload, not a claim of bytes accepted by production.
									if (lane === 'download' && !seenPayload && chunk.value.byteLength > 0 &&
										response.status === 200 && !response.headers.has('content-range') &&
										(!response.headers.get('content-encoding') || response.headers.get('content-encoding').toLowerCase() === 'identity') &&
										!options.signal?.aborted) {
										seenPayload = true
										open(request)
									}
								}
								return chunk
							} catch (error) {
								// A rejected read ends the observation, not the owned resources.
								// Keep the first outcome even if disposal happens later.
								recordBodyEnd('read-error')
								close(request, 'read-error')
								emit('read-error', request)
								throw error
							}
						},
						cancel: () => cancel(reader),
						releaseLock() {
							reader.releaseLock()
							locked = false
							request.released++
							emit('release', request)
							if (ended) drain(request)
						},
					}
				},
			},
		}
	}

	async function upload(url, options = {}, phaseId) {
		const { request, script } = start('upload', url, options, phaseId)
		const timers = new Set()
		let ready = false
		let finished = false
		let terminal = false
		let capability = upload.supportsLifecycle
		let response
		let disposal
		function lifecycle(type) {
			emit(type, request)
			if (capability || type === 'capability-lost') options.onLifecycle?.({ type, at: clock.now(), requestId: request.id })
		}
		function maybeOpen() {
			if (capability && ready && !finished && !terminal && request.attemptedBytes > 0) open(request)
		}
		function schedule(type, delay, callback) {
			if (delay === Infinity) return
			const id = clock.setTimeout(() => {
				timers.delete(id)
				if (!terminal) {
					lifecycle(type)
					callback()
				}
			}, delay)
			timers.add(id)
		}
		function terminate(reason) {
			if (terminal) return
			terminal = true
			close(request, reason)
			for (const timer of timers) clock.clearTimeout(timer)
			timers.clear()
		}
		function dispose() {
			if (!disposal) disposal = Promise.resolve().then(async () => {
				terminate('cancel')
				options.signal?.removeEventListener('abort', abort)
				if (response?.body) {
					request.cancelled++
					emit('cancel', request)
					await response.body.cancel()
				}
				request.bodyEndedAt = clock.now()
				request.bodyOutcome = response?.body ? 'cancel' : 'bodyless'
				lifecycle('close')
				drain(request)
			})
			return disposal
		}
		function abort() {
			lifecycle('abort')
			terminate('abort')
			// While awaiting headers, wait for the underlying operation to settle
			// (including deliberately late headers). Never mark it drained early.
			if (response) void dispose().catch(error => {
				request.cleanupError = error
			})
		}
		try {
			lifecycle('submitted')
			schedule('ready', script.readyMs ?? 0, () => { ready = true; maybeOpen() })
			schedule('finish', script.finishMs ?? 0, () => { finished = true; close(request, 'finish') })
			if (script.capabilityLostMs !== undefined) {
				schedule('capability-lost', script.capabilityLostMs, () => { capability = false; close(request, 'capability-lost') })
			}
			if (options.signal?.aborted) abort()
			else options.signal?.addEventListener('abort', abort, { once: true })
			response = await lanes.upload.fetch(url, options)
			lifecycle('response')
			terminate('response')
			if (options.signal?.aborted) throw options.signal.reason
			if (!finished) throw new Error('Upload response arrived before request body completion')
			if (response.ok) request.acknowledgedBytes = request.attemptedBytes
			settle(request, 'headers')
			emit('acknowledgement', request, { bytes: request.acknowledgedBytes, status: response.status })
			return { ...response, body: { cancel: dispose } }
		} catch (error) {
			lifecycle('error')
			terminate('error')
			settle(request, 'rejected')
			await dispose()
			throw error
		}
	}
	upload.supportsLifecycle = scripts.uploadLifecycle !== false

	function totals(lane) {
		const selected = requests.filter(request => request.lane === lane)
		return {
			requests: selected.length,
			attempted: selected.reduce((sum, request) => sum + request.attemptedBytes, 0),
			delivered: selected.reduce((sum, request) => sum + request.deliveredBytes, 0),
			acknowledged: selected.reduce((sum, request) => sum + request.acknowledgedBytes, 0),
		}
	}
	function assertNoOverlappingProbes() {
		assert.ok(peak.probe <= 1, 'overlapping latency probes (including cleanup)')
	}
	// Bind callbacks to their originating phase so stale timers cannot borrow a new phase ID.
	function bindPhase() {
		assert.ok(phase, 'no active phase')
		const id = phase.id
		const boundUpload = (url, options) => upload(url, options, id)
		boundUpload.supportsLifecycle = upload.supportsLifecycle
		return {
			download: (url, options) => fetchBody('download', url, options, id),
			probe: (url, options) => fetchBody('probe', url, options, id),
			upload: boundUpload,
		}
	}
	function assertNoPostStageDispatch() {
		for (const request of requests) {
			const owner = phases.find(item => item.id === request.phaseId)
			assert.ok(owner, 'request outside phase')
			assert.equal(request.observedPhaseId, owner.id, 'request dispatched outside its originating phase')
			assert.ok(request.at >= owner.openedAt, 'request before phase')
			// A dispatch before a subsequently observed tied close consumes a slot.
			assert.ok(owner.closedAt === null || request.at <= owner.closedAt, 'request after phase')
			if (request.lane === 'probe') assert.ok(!owner.warmup, 'probe during warmup')
			else assert.equal(request.lane, owner.stage, 'load request in wrong stage')
		}
	}
	function assertConsumed() {
		for (const lane of Object.values(lanes)) lane.assertConsumed()
	}
	function assertClean() {
		assert.equal(phase, null, 'phase remains open')
		for (const request of requests) assert.equal(request.cleanupError, undefined, 'upload cleanup failed')
		assert.equal(outstanding.size, 0, 'quality transport resources remain active')
		for (const lane of Object.values(lanes)) lane.assertClean()
	}
	return {
		download: (url, options) => fetchBody('download', url, options),
		probe: (url, options) => fetchBody('probe', url, options),
		upload, beginPhase, endPhase, bindPhase, requests, events, phases, peak, totals,
		assertNoOverlappingProbes, assertNoPostStageDispatch, assertConsumed, assertClean,
	}
}
