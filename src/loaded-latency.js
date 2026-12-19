// Internal phase scheduler shared by future download and upload integrations.
// The runner owns transport cancellation and its run-wide outstanding guard.
// Windows are half-open; close reconciles outcomes by monotonic timestamps.
export function validateLoadedLatencyOptions(options) {
	if (!options || typeof options !== 'object' ||
		typeof options.url !== 'string' || !options.url ||
		typeof options.runner?.start !== 'function' ||
		!Number.isSafeInteger(options.sampleIntervalMs ?? 250) ||
		(options.sampleIntervalMs ?? 250) < 100 || (options.sampleIntervalMs ?? 250) > 5000 ||
		!Number.isSafeInteger(options.probeTimeoutMs ?? 1000) ||
		(options.probeTimeoutMs ?? 1000) < 100 || (options.probeTimeoutMs ?? 1000) > 5000 ||
		!Number.isSafeInteger(options.maxProbesPerStage ?? 32) ||
		(options.maxProbesPerStage ?? 32) < 1 || (options.maxProbesPerStage ?? 32) > 64) {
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
			attempts.length >= maxProbesPerStage || pending || runner.busy) return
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
		const attempt = { owner, controller, outcome: null, dispatchedAt: now() }
		attempts.push(attempt)
		lastDispatch = attempt.dispatchedAt
		pending = attempt
		// Both promises are observed. A closed interval cannot be reopened by
		// late callbacks, and stop never waits for transport cleanup.
		handle.result.then(outcome => {
			attempt.outcome = outcome
			attempt.dispatchedAt = outcome.startedAt
		}, () => {}).then(() => {
			// In the fast path the runner has already released the guard.
			if (pending === attempt && !runner.busy) {
				pending = undefined
				wake()
			}
		})
		handle.drained.then(drained => {
			if (pending !== attempt || !drained) return
			pending = undefined
			wake()
		}, () => {})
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
	function stop(at = now()) {
		stopped = true
		close(at)
		signal?.removeEventListener('abort', abort)
	}
	function abort() { stop(now()) }
	signal?.addEventListener('abort', abort, { once: true })
	if (signal?.aborted) abort()

	function snapshot() {
		// The stage has stopped before calling snapshot. Pending observations
		// are discarded; late results cannot change the returned value.
		const samples = []
		let failed = 0
		let discarded = 0
		for (const attempt of attempts) {
			const outcome = attempt.outcome
			const cutoff = attempt.owner.closedAt ?? deadlineMs
			if (!outcome || outcome.startedAt >= cutoff || outcome.endedAt >= cutoff ||
				outcome.status === 'cancelled') discarded++
			else if (outcome.status === 'success') samples.push(outcome.elapsedMs)
			else failed++
		}
		return { attempted: attempts.length, successful: samples.length, failed, discarded, samples }
	}
	return { open, close, stop, snapshot }
}
