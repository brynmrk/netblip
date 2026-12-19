import { consumeOneByteRange, validateOneByteRange } from './range.js'
import { NetworkAbortError, NetworkTimeoutError } from './network.js'

export function latencyProbeMethod(url) {
	try {
		const host = new URL(url).hostname
		return host === 'nflxvideo.net' || host.endsWith('.nflxvideo.net') ? 'range' : 'head'
	} catch {
		return 'head'
	}
}

function requestOptions(method, signal, strict) {
	return {
		method: method === 'range' ? 'GET' : 'HEAD',
		...(method === 'range' ? {
			headers: strict ? { Range: 'bytes=0-0', 'Accept-Encoding': 'identity' } : { Range: 'bytes=0-0' },
		} : {}),
		cache: 'no-store',
		...(strict ? { redirect: 'error' } : {}),
		signal,
	}
}

// Preserve the legacy transport options, mock support and error behavior.
export async function legacyLatencyProbe(url, method, signal, transport = globalThis.fetch) {
	const response = await transport(url, requestOptions(method, signal, false))
	if (!response.ok) throw new Error(`Latency probe failed: ${response.status}`)
	if (method === 'range') await consumeOneByteRange(response, signal)
}

export function legacyLatencySummary(times) {
	if (times.length === 0) throw new Error('All latency probes failed')
	const avg = times.reduce((a, b) => a + b, 0) / times.length
	return {
		avg: Math.round(avg),
		min: Math.round(Math.min(...times)),
		max: Math.round(Math.max(...times)),
		jitter: Math.round(times.reduce((a, b) => a + Math.abs(b - avg), 0) / times.length),
	}
}

// Internal only. Create one runner per invocation and share across phases.
// Result observes the probe; drained reports completion of owned cleanup.
// If cleanup cannot be confirmed, drained resolves false and busy stays true.
export function createLatencyProbeRunner(dependencies = {}) {
	const {
		now = () => performance.now(),
		fetch: transport = (...args) => globalThis.fetch(...args),
		setTimeout: schedule = globalThis.setTimeout,
		clearTimeout: clear = globalThis.clearTimeout,
	} = dependencies
	let outstanding = false
	const availableListeners = new Set()

	// Removable subscriptions avoid retaining a stopped phase through a
	// noncooperative probe's unresolved drain promise. Notify only after
	// start() has returned, including synchronous transport failures.
	function onAvailable(listener) {
		availableListeners.add(listener)
		return () => availableListeners.delete(listener)
	}
	function releaseGuard() {
		outstanding = false
		queueMicrotask(() => {
			for (const listener of [...availableListeners]) {
				if (!outstanding && availableListeners.has(listener)) listener()
			}
		})
	}

	// Absolute monotonic deadline, already clipped by the owning stage.
	// Null means no dispatch (busy, cancelled parent, or expired deadline).
	function start(url, { signal, deadlineMs } = {}) {
		if (!Number.isFinite(deadlineMs)) throw new RangeError('Invalid probe deadline')
		const method = latencyProbeMethod(url)
		if (outstanding || signal?.aborted || now() >= deadlineMs) return null
		let startedAt
		outstanding = true
		const controller = new AbortController()
		let resolveResult
		const result = new Promise(resolve => { resolveResult = resolve })
		let observed = false
		let observation = null
		let timer
		let reader
		let response
		let consumed = false
		let cancellation
		let cleanupFailed = false

		function dispose() {
			const target = reader ?? response?.body
			if (!target || consumed) return null
			if (!cancellation) {
				// Assign before invoking cancellation, including synchronous throws.
				cancellation = Promise.resolve().then(() => target.cancel()).catch(() => {
					cleanupFailed = true
				})
			}
			return cancellation
		}
		function settle(status) {
			if (observed) return
			const endedAt = now()
			if (signal?.aborted) status = 'cancelled'
			else if (endedAt >= deadlineMs) status = 'timeout'
			observed = true
			clear(timer)
			signal?.removeEventListener('abort', abort)
			observation = Object.freeze({
				status, method, startedAt, endedAt, deadlineMs,
				elapsedMs: status === 'success' ? endedAt - startedAt : null,
			})
			resolveResult(observation)
			if (status !== 'success') {
				controller.abort()
				void dispose()
			}
		}
		function abort() { settle('cancelled') }
		function armDeadline() {
			// Native timers may wake before a fractional monotonic deadline.
			// Round up and recheck the clock rather than trusting timer delivery.
			timer = schedule(() => {
				if (observed) return
				if (signal?.aborted) settle('cancelled')
				else if (now() >= deadlineMs) settle('timeout')
				else armDeadline()
			}, Math.max(0, Math.ceil(deadlineMs - now())))
		}
		function check() {
			if (signal?.aborted || controller.signal.aborted || now() >= deadlineMs) {
				settle(signal?.aborted ? 'cancelled' : 'timeout')
				throw new Error('Probe stopped')
			}
		}

		signal?.addEventListener('abort', abort, { once: true })
		armDeadline()
		// Setup is not a dispatch. Recheck the absolute cutoff immediately
		// before invoking the transport, and do not consume an attempt if late.
		startedAt = now()
		if (signal?.aborted || startedAt >= deadlineMs) {
			clear(timer)
			signal?.removeEventListener('abort', abort)
			outstanding = false
			return null
		}
		// The operation owns late-response disposal even after result settles.
		const drained = (async () => {
			try {
				response = await transport(url, requestOptions(method, controller.signal, true))
				check()
				if (response.redirected || !Number.isInteger(response.status) ||
					response.status < 200 || response.status >= 300) throw new Error('Invalid probe response')
				if (method === 'range') {
					if (typeof response.headers?.get !== 'function') throw new Error('Missing range headers')
					validateOneByteRange(response)
					const encoding = response.headers.get('content-encoding')
					if (encoding !== null && encoding.toLowerCase() !== 'identity') throw new Error('Invalid range encoding')
					if (!response.body?.getReader) throw new Error('Missing range stream')
					reader = response.body.getReader()
					let bytes = 0
					for (;;) {
						check()
						const chunk = await reader.read()
						check()
						if (chunk.done) break
						if (!(chunk.value instanceof Uint8Array)) throw new Error('Invalid range chunk')
						bytes += chunk.value.byteLength
						if (bytes > 1) throw new Error('Oversized range response')
					}
					if (bytes !== 1) throw new Error('Partial range response')
					consumed = true
				}
				// HEAD observation ends at validated headers; disposal is separate.
				settle('success')
				// No body is expected on HEAD. Cancel it and signal the underlying
				// transport promptly without revising the validated header timing.
				if (method === 'head' && response.body) controller.abort()
			} catch {
				settle('failed')
			} finally {
				// Cancel invalid/late/unexpected bodies. Never release a reader
				// before a pending read settles. Fast successful paths clear the
				// guard synchronously before result continuations run.
				const cleanup = dispose()
				if (cleanup) await cleanup
				if (reader) {
					try { reader.releaseLock() } catch { cleanupFailed = true }
				}
				if (!cleanupFailed) releaseGuard()
			}
			return !cleanupFailed
		})()
		return { startedAt, result, drained, get observation() { return observation } }
	}
	return { start, now, onAvailable, get busy() { return outstanding } }
}

// Strict idle collector, not wired into the public API until #84.
// Caller supplies the same runner used by loaded stages. No extra idle
// probes or sleeps. The configured sample count is a dispatch ceiling.
export async function collectQualityIdle(url, samples, {
	runner, signal, timeoutMs = 15000, probeTimeoutMs = 1000,
}) {
	if (!Number.isSafeInteger(samples) || samples < 1 || samples > 100 ||
		!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300000 ||
		!Number.isSafeInteger(probeTimeoutMs) || probeTimeoutMs < 1 || probeTimeoutMs > 5000) {
		throw new RangeError('Invalid idle probe limits')
	}
	const deadline = runner.now() + timeoutMs
	const times = []
	const outcomes = []
	function checkStage() {
		if (signal?.aborted) throw new NetworkAbortError('latency', signal.reason)
		if (runner.now() >= deadline) throw new NetworkTimeoutError('latency', timeoutMs)
	}
	for (let i = 0; i < samples; i++) {
		checkStage()
		const handle = runner.start(url, {
			signal, deadlineMs: Math.min(deadline, runner.now() + probeTimeoutMs),
		})
		if (!handle) break
		const outcome = await handle.result
		checkStage()
		outcomes.push(outcome)
		if (outcome.status === 'success') times.push(outcome.elapsedMs)
	}
	checkStage()
	return { samples: times, outcomes, latency: legacyLatencySummary(times) }
}
