// Internal CLI scheduling seam. The package root exports are unchanged.
// Keep measurement deadlines on their own clocks; only the inter-run wait
// is replaceable by isolated test preloads.
export function waitForWatchInterval(ms, signal) {
	return new Promise(resolve => {
		function done() {
			clearTimeout(timer)
			signal.removeEventListener('abort', done)
			resolve()
		}
		const timer = setTimeout(done, ms)
		signal.addEventListener('abort', done, { once: true })
		if (signal.aborted) done()
	})
}

// This internal object is shared with a test-only subprocess preload.
// Normal CLI invocations have no flag/env option to change the clock.
export const watchTiming = {
	now: () => Date.now(),
	wait: waitForWatchInterval,
}

export async function runWatchLoop({ intervalMs, signal, runOnce, onWait, timing = watchTiming }) {
	while (!signal.aborted) {
		const start = timing.now()
		await runOnce()
		if (signal.aborted) break
		const wait = Math.max(0, intervalMs - (timing.now() - start))
		if (wait > 0) {
			onWait(wait)
			await timing.wait(wait, signal)
		}
	}
}
