import { randomFillSync } from 'node:crypto'
import { uploadTransport } from './upload-transport.js'
import { NetworkAbortError, NetworkTimeoutError } from './network.js'
import { createLoadedLatencySampler, validateLoadedLatencyOptions } from './loaded-latency.js'

// Internal stage API; public configuration integration belongs to #49.
export async function measureAdaptiveUpload(url, options = {}, dependencies = {}) {
	const { durationMs = 5000, warmupDurationMs = 0, maxUploadBytes = 20971520, maxUploadProbeBytes = 8388608, timeoutMs = 60000, signal, loadedLatency } = options
	const { now = () => performance.now(), fetch: transport = uploadTransport, setTimeout: schedule = globalThis.setTimeout, clearTimeout: clear = globalThis.clearTimeout } = dependencies
	if (!Number.isSafeInteger(durationMs) || durationMs < 250 || durationMs > 30000 ||
		!Number.isSafeInteger(maxUploadBytes) || maxUploadBytes < 1 || maxUploadBytes > 104857600 ||
		!Number.isSafeInteger(maxUploadProbeBytes) || maxUploadProbeBytes < 1 || maxUploadProbeBytes > 8388608 ||
		!Number.isSafeInteger(warmupDurationMs) || warmupDurationMs < 0 || warmupDurationMs > 30000 ||
		!Number.isSafeInteger(timeoutMs) || timeoutMs <= durationMs + warmupDurationMs || timeoutMs > 2147483647) {
		throw new RangeError('Invalid adaptive upload limits')
	}
	if (loadedLatency !== undefined) validateLoadedLatencyOptions(loadedLatency)
	if (signal?.aborted) throw new NetworkAbortError('upload', signal.reason)
	const stageStart = now()
	let requests = 0
	let attempted = 0
	if (warmupDurationMs) await runPhase(warmupDurationMs, true)
	return runPhase(durationMs, false)

	async function runPhase(phaseDuration, warmup) {
		const controller = new AbortController()
		const planned = new Error('Measurement deadline')
		const start = warmup || !warmupDurationMs ? stageStart : now()
		const deadline = start + phaseDuration
		const quality = !warmup && loadedLatency !== undefined
		let unsupported = quality && transport.supportsLifecycle !== true
		const sampler = quality && !unsupported ? createLoadedLatencySampler(loadedLatency, {
			now, setTimeout: schedule, clearTimeout: clear, signal, deadlineMs: Math.min(deadline, stageStart + timeoutMs),
		}) : null
		let detachLifecycle = null
		let inspectLifecycle = null
		function loseCapability() {
			unsupported = true
			sampler?.stop(now())
		}
		const cap = Math.min(maxUploadProbeBytes, maxUploadBytes)
		let size = Math.min(262144, cap)
		let acknowledged = 0
		let stoppedAt
		let rejectPending
		let inFlight
		const cleanup = []
		function dispose(response) {
			try {
				const task = Promise.resolve(response?.body?.cancel()).catch(() => {})
				if (warmup) cleanup.push(task)
			} catch {}
		}
		function race(operation) {
			inFlight = Promise.resolve(operation).then(() => {}, () => {})
			return new Promise((resolve, reject) => {
				rejectPending = reject
				Promise.resolve(operation).then(response => {
					if (rejectPending !== reject) { dispose(response); return }
					rejectPending = undefined
					resolve(response)
				}, error => {
					if (rejectPending !== reject) return
					rejectPending = undefined
					reject(error)
				})
				if (controller.signal.aborted) {
					rejectPending = undefined
					reject(controller.signal.reason)
				}
			})
		}
		function terminate(reason) {
			if (controller.signal.aborted) return
			stoppedAt = now()
			inspectLifecycle?.()
			sampler?.stop(stoppedAt)
			detachLifecycle?.()
			const reject = rejectPending
			rejectPending = undefined
			controller.abort(reason)
			reject?.(reason)
		}
		function externalAbort() { terminate(new NetworkAbortError('upload', signal.reason)) }
		function check() {
			if (signal?.aborted) throw new NetworkAbortError('upload', signal.reason)
			if (now() >= stageStart + timeoutMs) {
				const error = new NetworkTimeoutError('upload', timeoutMs)
				terminate(error)
				throw error
			}
			if (controller.signal.aborted) throw controller.signal.reason
			if (now() >= deadline) { terminate(planned); throw planned }
		}
		const deadlineTimer = schedule(() => terminate(now() >= stageStart + timeoutMs ? new NetworkTimeoutError('upload', timeoutMs) : planned), phaseDuration)
		const hardTimer = schedule(() => terminate(new NetworkTimeoutError('upload', timeoutMs)), Math.max(0, stageStart + timeoutMs - now()))
		signal?.addEventListener('abort', externalAbort, { once: true })
		try {
			for (; requests < 128 && attempted < maxUploadBytes;) {
				check()
				const probeStart = now()
				size = Math.min(size, cap, maxUploadBytes - attempted)
				let payload = randomFillSync(new Uint8Array(size))
				check()
				attempted += size
				requests++
				let operation
				let submitted = false
				let ready = false
				let finished = false
				let terminal = false
				let responded = false
				let openedAt = null
				let lifecycleActive = quality && !unsupported
				if (lifecycleActive && transport.supportsLifecycle !== true) {
					loseCapability()
					lifecycleActive = false
				}
				function onLifecycle(event) {
					if (!lifecycleActive || unsupported || controller.signal.aborted) return
					const type = event?.type
					if (type === 'capability-lost' || transport.supportsLifecycle !== true) { loseCapability(); return }
					if (type === 'submitted') submitted = true
					else if (type === 'ready') ready = true
					else if (type === 'finish') {
						if (terminal) return
						finished = true
						sampler.close(now())
					} else if (['response', 'error', 'abort', 'close'].includes(type)) {
						if (type === 'response') responded = true
						if (!finished && type === 'response') {
							// The actual finish boundary is unknown. Outcomes in this
							// interval cannot establish eligibility, even failures.
							if (openedAt !== null) sampler.close(openedAt)
							loseCapability()
						}
						terminal = true
						sampler.close(now())
					} else { loseCapability(); return }
					if (submitted && ready && !finished && !terminal && !unsupported && openedAt === null) {
						openedAt = now()
						sampler.open()
					}
				}
				// Adapters advertise capability before dispatch and report submission
				// when req.end/body submission succeeds. A missing submission on
				// settlement or cutoff means instrumentation was incomplete.
				inspectLifecycle = () => {
					if (lifecycleActive && (!submitted || transport.supportsLifecycle !== true)) loseCapability()
				}
				detachLifecycle = () => { lifecycleActive = false; inspectLifecycle = null }
				try {
					operation = transport(url, {
						method: 'POST', body: payload, cache: 'no-store', redirect: 'error', awaitClose: warmup,
						headers: { 'Content-Type': 'application/octet-stream' }, signal: controller.signal,
						...(lifecycleActive ? { onLifecycle } : {}),
					})
				} finally { payload = undefined }
				const response = await race(operation)
				operation = undefined
				// Successful transport settlement must have observed submission and
				// local finish. Missing instrumentation is not a throughput failure.
				if (lifecycleActive && !unsupported && (!submitted || !finished || !responded || transport.supportsLifecycle !== true)) {
					if (!finished && openedAt !== null) sampler.close(openedAt)
					loseCapability()
				}
				sampler?.close(now())
				detachLifecycle()
				try {
					check()
					if (response.status < 200 || response.status >= 300 || !Number.isInteger(response.status)) {
						throw new Error('Upload probe failed: ' + response.status)
					}
					const observed = now()
					if (observed >= deadline) { check(); }
					acknowledged += size
					if (attempted === maxUploadBytes || requests === 128) {
						stoppedAt = observed
						break
					}
					const elapsed = observed - probeStart
					const estimate = elapsed > 0 ? Math.floor(size * 500 / elapsed) : size * 2
					size = Math.max(1, Math.min(size * 2, Math.max(Math.ceil(size / 2), estimate), cap, maxUploadBytes - attempted))
				} finally { dispose(response) }
				if (warmup) await race(Promise.all(cleanup.splice(0)))
			}
		} catch (error) {
			if (signal?.aborted) throw new NetworkAbortError('upload', signal.reason)
			if (now() >= stageStart + timeoutMs) throw new NetworkTimeoutError('upload', timeoutMs)
			if (error !== planned) throw error
		} finally {
			sampler?.stop(stoppedAt ?? now())
			detachLifecycle?.()
			clear(deadlineTimer)
			clear(hardTimer)
			signal?.removeEventListener('abort', externalAbort)
		}
		if (signal?.aborted) throw new NetworkAbortError('upload', signal.reason)
		if (now() >= stageStart + timeoutMs) throw new NetworkTimeoutError('upload', timeoutMs)
		if (warmup) {
			// Do not start a measured probe while a cancelled warmup operation is unsettled.
			if (inFlight) await new Promise((resolve, reject) => {
				const timer = schedule(() => finish(new NetworkTimeoutError('upload', timeoutMs)), Math.max(0, stageStart + timeoutMs - now()))
				function abort() { finish(new NetworkAbortError('upload', signal.reason)) }
				function finish(error) {
					clear(timer)
					signal?.removeEventListener('abort', abort)
					if (signal?.aborted) reject(new NetworkAbortError('upload', signal.reason))
					else if (error) reject(error)
					else resolve()
				}
				signal?.addEventListener('abort', abort, { once: true })
				if (signal?.aborted) abort()
				inFlight.then(() => Promise.all(cleanup)).then(() => finish())
			})
			if (signal?.aborted) throw new NetworkAbortError('upload', signal.reason)
			if (now() >= stageStart + timeoutMs) throw new NetworkTimeoutError('upload', timeoutMs)
			return
		}
		const elapsed = (stoppedAt ?? now()) - start
		const mbps = acknowledged * 8 / (elapsed * 1000)
		if (!acknowledged || elapsed <= 0 || !Number.isFinite(mbps)) {
			const error = new Error('No valid adaptive upload sample')
			error.code = 'NETBLIP_NO_SAMPLE'
			error.stage = 'upload'
			throw error
		}
		const speed = Math.round(mbps * 100) / 100
		if (!quality) return speed
		const loaded = sampler?.snapshot() ?? { attempted: 0, successful: 0, failed: 0, discarded: 0, samples: [] }
		if (unsupported) {
			loaded.discarded += loaded.successful
			loaded.successful = 0
			loaded.samples = []
		}
		return { mbps: speed, loaded: { ...loaded, unsupported } }
	}
}
