// Internal phase scheduler shared by future download and upload integrations.
// The runner owns transport cancellation and its run-wide outstanding guard.
// Windows are half-open; stop/snapshot reconcile outcomes by timestamps.
export function validateLoadedLatencyOptions(options) {
	if (!options || typeof options !== 'object' ||
		typeof options.url !== 'string' || !options.url ||
		typeof options.runner?.start !== 'function' ||
		typeof options.runner?.onAvailable !== 'function') {
		throw new RangeError('Invalid loaded latency limits')
	}
	const { sampleIntervalMs = 250, probeTimeoutMs = 1000, maxProbesPerStage = 32 } = options
	if (!Number.isSafeInteger(sampleIntervalMs) || sampleIntervalMs < 100 || sampleIntervalMs > 5000 ||
		!Number.isSafeInteger(probeTimeoutMs) || probeTimeoutMs < 100 || probeTimeoutMs > 5000 ||
		!Number.isSafeInteger(maxProbesPerStage) || maxProbesPerStage < 1 || maxProbesPerStage > 64) {
		throw new RangeError('Invalid loaded latency limits')
	}
}

export function createLoadedLatencySampler(options, {
	now, setTimeout: schedule, clearTimeout: clear, signal, deadlineMs,
}) {
	validateLoadedLatencyOptions(options)
	const { url, runner, sampleIntervalMs = 250, probeTimeoutMs = 1000, maxProbesPerStage = 32 } = options
	const attempts = []
	let window
	let pending
	let timer
	let lastDispatch = -Infinity
	let stopped = false

	function clearWake() {
		if (timer !== undefined) clear(timer)
		timer = undefined
	}
	function wake() {
		clearWake()
		if (stopped || !window || signal?.aborted || now() >= deadlineMs ||
			attempts.length >= maxProbesPerStage || runner.busy) return
		pending = undefined
		const next = lastDispatch + sampleIntervalMs
		if (now() < next) {
			if (next < deadlineMs) timer = schedule(wake, Math.max(1, Math.ceil(next - now())))
			return
		}
		const owner = window
		const controller = new AbortController()
		const handle = runner.start(url, {
			signal: controller.signal, deadlineMs: Math.min(deadlineMs, now() + probeTimeoutMs),
		})
		if (!handle) return
		const attempt = { owner, controller, handle }
		attempts.push(attempt)
		lastDispatch = handle.startedAt
		pending = attempt
		// A synchronous transport callback may have stopped the phase
		// before start returned. Count the dispatch but cancel it promptly.
		if (stopped || window !== owner || signal?.aborted) controller.abort()
	}
	function open() {
		if (stopped || window || signal?.aborted || now() >= deadlineMs) return
		window = { openedAt: now(), closedAt: null }
		wake()
	}
	function close(at = now()) {
		clearWake()
		if (!window) return
		const owner = window
		owner.closedAt = Math.min(at, deadlineMs)
		window = undefined
		if (pending?.owner === owner) pending.controller.abort()
	}
	// Observe release of *any* probe in the invocation, including one
	// inherited from an earlier stage. No polling or unresolved promise
	// reaction retaining the sampler after its phase has stopped.
	const unsubscribe = runner.onAvailable(wake)
	function stop(at = now()) {
		if (stopped) return
		stopped = true
		unsubscribe()
		signal?.removeEventListener('abort', abort)
		close(at)
		pending = undefined
	}
	function abort() { stop(now()) }
	signal?.addEventListener('abort', abort, { once: true })
	if (signal?.aborted) abort()

	function snapshot() {
		if (!stopped) throw new Error('Loaded latency phase has not stopped')
		// Read synchronously recorded outcomes rather than relying on the
		// ordering of promise reactions. Late transport cannot revise the
		// returned value, and equality at close always invalidates.
		const samples = []
		let failed = 0
		let discarded = 0
		for (const { owner, handle } of attempts) {
			const outcome = handle.observation
			const cutoff = owner.closedAt ?? deadlineMs
			if (!outcome || outcome.startedAt < owner.openedAt ||
				outcome.startedAt >= cutoff || outcome.endedAt >= cutoff ||
				outcome.status === 'cancelled') discarded++
			else if (outcome.status === 'success') samples.push(outcome.elapsedMs)
			else failed++
		}
		return { attempted: attempts.length, successful: samples.length, failed, discarded, samples }
	}
	return { open, close, stop, snapshot }
}
