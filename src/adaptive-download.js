import { NetworkAbortError, NetworkTimeoutError } from './network.js'

// Internal stage API; public configuration integration belongs to #49.
export async function measureAdaptiveDownload(url, options = {}, dependencies = {}) {
	const { durationMs = 5000, maxDownloadBytes = 52428800, timeoutMs = 60000, signal, builtinCloudflare = false } = options
	const { now = () => performance.now(), fetch: transport = globalThis.fetch, setTimeout: schedule = globalThis.setTimeout, clearTimeout: clear = globalThis.clearTimeout } = dependencies
	if (!Number.isSafeInteger(durationMs) || durationMs < 250 || durationMs > 30000 ||
		!Number.isSafeInteger(maxDownloadBytes) || maxDownloadBytes < 1 || maxDownloadBytes > 104857600 ||
		!Number.isSafeInteger(timeoutMs) || timeoutMs <= durationMs || timeoutMs > 2147483647) {
		throw new RangeError('Invalid adaptive download limits')
	}
	if (signal?.aborted) throw new NetworkAbortError('download', signal.reason)
	const controller = new AbortController()
	const planned = new Error('Measurement deadline')
	const start = now()
	const deadline = start + durationMs
	let bytes = 0
	let stoppedAt
	let reader
	let rejectStop
	const stop = new Promise((_, reject) => { rejectStop = reject })
	// The stop promise may reject between operations.
	stop.catch(() => {})
	function terminate(reason) {
		if (controller.signal.aborted) return
		stoppedAt = now()
		controller.abort(reason)
		rejectStop(reason)
	}
	function externalAbort() { terminate(new NetworkAbortError('download', signal.reason)) }
	function check() {
		if (signal?.aborted) throw new NetworkAbortError('download', signal.reason)
		if (now() >= start + timeoutMs) throw new NetworkTimeoutError('download', timeoutMs)
		if (controller.signal.aborted) throw controller.signal.reason
		if (now() >= deadline) { terminate(planned); throw planned }
	}
	function dispose(body) {
		try { Promise.resolve(body?.cancel()).catch(() => {}) } catch {}
	}
	function release(current) {
		try { current.releaseLock() } catch {}
	}
	const deadlineTimer = schedule(() => terminate(planned), durationMs)
	const hardTimer = schedule(() => terminate(new NetworkTimeoutError('download', timeoutMs)), timeoutMs)
	signal?.addEventListener('abort', externalAbort, { once: true })
	try {
		for (let count = 0; count < 128 && bytes < maxDownloadBytes; count++) {
			check()
			const target = builtinCloudflare
				? 'https://speed.cloudflare.com/__down?bytes=' + Math.min(maxDownloadBytes - bytes, 25000000)
				: url
			const responsePromise = Promise.resolve(transport(target, {
				cache: 'no-store', redirect: 'error', headers: { 'Accept-Encoding': 'identity' }, signal: controller.signal,
			})).then(response => {
				try { check() } catch (error) { dispose(response.body); throw error }
				return response
			})
			const response = await Promise.race([responsePromise, stop])
			try {
				check()
				const encoding = response.headers.get('content-encoding')
				if (response.status !== 200 || !response.body || (encoding && encoding.toLowerCase() !== 'identity')) {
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
					const chunk = await Promise.race([pendingRead, stop])
					pendingRead = undefined
					check()
					if (chunk.done) {
						completed = true
						if (!probeBytes) throw new Error('Empty adaptive download response')
						break
					}
					const accepted = Math.min(chunk.value.byteLength, maxDownloadBytes - bytes)
					bytes += accepted
					probeBytes += accepted
				}
			} finally {
				if (!completed) dispose(current)
				if (pendingRead) {
					// A noncooperative read must not delay settlement. Release when it settles.
					pendingRead.then(() => release(current), () => release(current))
				} else release(current)
				reader = undefined
			}
		}
	} catch (error) {
		if (error !== planned) throw error
	} finally {
		clear(deadlineTimer)
		clear(hardTimer)
		signal?.removeEventListener('abort', externalAbort)
	}
	if (signal?.aborted) throw new NetworkAbortError('download', signal.reason)
	const elapsed = (stoppedAt ?? now()) - start
	const mbps = bytes * 8 / (elapsed * 1000)
	if (!bytes || elapsed <= 0 || !Number.isFinite(mbps)) {
		const error = new Error('No valid adaptive download sample')
		error.code = 'NETBLIP_NO_SAMPLE'
		error.stage = 'download'
		throw error
	}
	return Math.round(mbps * 100) / 100
}
