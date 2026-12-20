// Loaded explicitly by the four five-run CLI integration subprocesses only.
// Real network, progress, history, clock, abort and signals remain intact.
// Skip just the first four inter-run waits, then retain the genuine idle
// timer after run five so the parent can test cancellation while waiting.
import assert from 'node:assert/strict'
import { watchTiming, waitForWatchInterval } from '../../src/watch-scheduler.js'

let waits = 0
watchTiming.wait = function (ms, signal) {
	assert.ok(ms > 0 && ms <= 10000, 'Expected the configured ten-second watch interval')
	waits++
	assert.ok(waits <= 5, 'Unexpected sixth watch interval')
	if (waits <= 4) {
		process.stderr.write('watch fixture: release interval #' + waits + '\n')
		return waitForWatchInterval(0, signal)
	}
	process.stderr.write('watch fixture: retain native interval #5\n')
	return waitForWatchInterval(ms, signal)
}
