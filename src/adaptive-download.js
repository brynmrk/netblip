import { NetworkAbortError, NetworkTimeoutError } from './network.js'
import { createLoadedLatencySampler, validateLoadedLatencyOptions } from './loaded-latency.js'

// Internal stage API; public configuration integration belongs to #49.
export async function measureAdaptiveDownload(url, options = {}, dependencies = {}) {
	const { durationMs = 5000, warmupDurationMs = 0, maxDownloadBytes = 52428800, timeoutMs = 60000, signal, builtinCloudflare = false, loadedLatency } = options
	const { now = () => performance.now(), fetch: transport = globalThis.fetch, setTimeout: schedule = globalThis.setTimeout, clearTimeout: clear = globalThis.clearTimeout } = dependencies
	if (!Number.isSafeInteger(durationMs) || durationMs < 250 || durationMs > 30000 ||
		!Number.isSafeInteger(maxDownloadBytes) || maxDownloadBytes < 1 || maxDownloadBytes > 104857600 ||
		!Number.isSafeInteger(warmupDurationMs) || warmupDurationMs < 0 || warmupDurationMs > 30000 ||
		!Number.isSafeInteger(timeoutMs) || timeoutMs <= durationMs + warmupDurationMs || timeoutMs > 2147483647) {
		throw new RangeError('Invalid adaptive download limits')
	}
	if (loadedLatency !== undefined) validateLoadedLatencyOptions(loadedLatency)
	if (signal?.aborted) throw new NetworkAbortError('download', signal.reason)
	const stageStart = now()
	let requests = 0
	let bytes = 0
	if (warmupDurationMs) await runPhase(warmupDurationMs, true)
	return runPhase(durationMs, false)

	async function runPhase(phaseDuration, warmup) {
		const initialBytes = bytes
		const controller = new AbortController()
		const planned = new Error('Measurement deadline')
		const start = warmup || !warmupDurationMs ? stageStart : now()
		const deadline = start + phaseDuration
		const sampler = !warmup && loadedLatency !== undefined ? createLoadedLatencySampler(loadedLatency, {
			now, setTimeout: schedule, clearTimeout: clear, signal, deadlineMs: Math.min(deadline, stageStart + timeoutMs),
		}) : null
		let stoppedAt
		let rejectPending
		let inFlight
		const cleanup = []
		function race(operation, onLate = () => {}) {
			inFlight = Promise.resolve(operation).then(() => {}, () => {})
			return new Promise((resolve, reject) => {
				rejectPending = reject
				Promise.resolve(operation).then(value => {
					if (rejectPending !== reject) { onLate(value); return }
					rejectPending = undefined
					resolve(value)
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
			sampler?.stop(stoppedAt)
			const reject = rejectPending
			rejectPending = undefined
			controller.abort(reason)
			reject?.(reason)
		}
		function externalAbort() { terminate(new NetworkAbortError('download', signal.reason)) }
		function check() {
			if (signal?.aborted) throw new NetworkAbortError('download', signal.reason)
			if (now() >= stageStart + timeoutMs) throw new NetworkTimeoutError('download', timeoutMs)
			if (controller.signal.aborted) throw controller.signal.reason
			if (now() >= deadline) { terminate(planned); throw planned }
		}
		function dispose(body) {
			try {
				const task = Promise.resolve(body?.cancel()).catch(() => {})
				if (warmup) cleanup.push(task)
			} catch {}
		}
		function release(current) {
			try { current.releaseLock() } catch {}
		}
		const deadlineTimer = schedule(() => terminate(now() >= stageStart + timeoutMs ? new NetworkTimeoutError('download', timeoutMs) : planned), phaseDuration)
		const hardTimer = schedule(() => terminate(new NetworkTimeoutError('download', timeoutMs)), Math.max(0, stageStart + timeoutMs - now()))
		signal?.addEventListener('abort', externalAbort, { once: true })
		try {
			for (; requests < 128 && bytes < maxDownloadBytes;) {
				check()
				const target = builtinCloudflare
					? 'https://speed.cloudflare.com/__down?bytes=' + Math.min(maxDownloadBytes - bytes, 25000000)
					: url
				requests++
				const response = await race(transport(target, {
					cache: 'no-store', redirect: 'error', headers: { 'Accept-Encoding': 'identity' }, signal: controller.signal,
				}), response => dispose(response.body))
				let reader
				try {
					check()
					const encoding = response.headers.get('content-encoding')
					if (response.status !== 200 || !response.body || response.headers.has('content-range') || (encoding && encoding.toLowerCase() !== 'identity')) {
						throw new Error('Invalid adaptive download response')
					}
					reader = response.body.getReader()
				} catch (error) { dispose(response.body); throw error }
				const current = reader
				let completed = false
				let probeBytes = 0
				let pendingRead
				try {
					while (bytes < maxDownloadBytes) {
						check()
						pendingRead = Promise.resolve(current.read())
						const chunk = await race(pendingRead)
						pendingRead = undefined
						check()
						if (chunk.done) {
							sampler?.close(now())
							completed = true
							if (!probeBytes) throw new Error('Empty adaptive download response')
							if (requests === 128) stoppedAt = now()
							break
						}
						const accepted = Math.min(chunk.value.byteLength, maxDownloadBytes - bytes)
						bytes += accepted
						probeBytes += accepted
						if (bytes === maxDownloadBytes) {
							stoppedAt = now()
							sampler?.stop(stoppedAt)
						} else if (accepted > 0) sampler?.open()
					}
				} finally {
					sampler?.close(now())
					if (!completed) dispose(current)
					if (pendingRead) {
						// A noncooperative read must not delay settlement. Release when it settles.
						const releaseTask = pendingRead.then(() => release(current), () => release(current))
							if (warmup) cleanup.push(releaseTask)
					} else release(current)
				}
			}
		} catch (error) {
			if (signal?.aborted) throw new NetworkAbortError('download', signal.reason)
			if (now() >= stageStart + timeoutMs) throw new NetworkTimeoutError('download', timeoutMs)
			if (error !== planned) throw error
		} finally {
			sampler?.stop(stoppedAt ?? now())
			clear(deadlineTimer)
			clear(hardTimer)
			signal?.removeEventListener('abort', externalAbort)
		}
		if (signal?.aborted) throw new NetworkAbortError('download', signal.reason)
		if (now() >= stageStart + timeoutMs) throw new NetworkTimeoutError('download', timeoutMs)
		if (warmup) {
			// Do not start a measured probe while a cancelled warmup operation is unsettled.
			if (inFlight) await new Promise((resolve, reject) => {
				const timer = schedule(() => finish(new NetworkTimeoutError('download', timeoutMs)), Math.max(0, stageStart + timeoutMs - now()))
				function abort() { finish(new NetworkAbortError('download', signal.reason)) }
				function finish(error) {
					clear(timer)
					signal?.removeEventListener('abort', abort)
					if (signal?.aborted) reject(new NetworkAbortError('download', signal.reason))
					else if (error) reject(error)
					else resolve()
				}
				signal?.addEventListener('abort', abort, { once: true })
				if (signal?.aborted) abort()
				inFlight.then(() => Promise.all(cleanup)).then(() => finish())
			})
			if (signal?.aborted) throw new NetworkAbortError('download', signal.reason)
			if (now() >= stageStart + timeoutMs) throw new NetworkTimeoutError('download', timeoutMs)
			return
		}
		const elapsed = (stoppedAt ?? now()) - start
		const measuredBytes = bytes - initialBytes
		const mbps = measuredBytes * 8 / (elapsed * 1000)
		if (!measuredBytes || elapsed <= 0 || !Number.isFinite(mbps)) {
			const error = new Error('No valid adaptive download sample')
			error.code = 'NETBLIP_NO_SAMPLE'
			error.stage = 'download'
			throw error
		}
		const speed = Math.round(mbps * 100) / 100
		return sampler ? { mbps: speed, loaded: sampler.snapshot() } : speed
	}
}
