import test from 'node:test'
import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { runWatchLoop, waitForWatchInterval } from '../src/watch-scheduler.js'

test('watch scheduler preserves start-to-start interval and skips waits for overrun without overlap', async () => {
	const controller = new AbortController()
	let now = 0
	let active = false
	const starts = []
	const waits = []
	const notifications = []
	const durations = [2000, 12000, 1000, 0]
	await runWatchLoop({
		intervalMs: 10000,
		signal: controller.signal,
		async runOnce() {
			assert.equal(active, false)
			active = true
			const index = starts.length
			starts.push(now)
			await Promise.resolve()
			now += durations[index]
			active = false
			if (index === durations.length - 1) controller.abort()
		},
		onWait(ms) { notifications.push(ms) },
		timing: {
			now: () => now,
			async wait(ms, signal) {
				assert.equal(signal, controller.signal)
				assert.equal(active, false)
				waits.push(ms)
				now += ms
			},
		},
	})
	assert.deepEqual(starts, [0, 10000, 22000, 32000])
	assert.deepEqual(waits, [8000, 9000])
	assert.deepEqual(notifications, waits)
})

test('watch scheduler never starts after pre-abort or waits after active-run cancellation', async () => {
	for (const preAbort of [true, false]) {
		const controller = new AbortController()
		if (preAbort) controller.abort()
		let calls = 0
		await runWatchLoop({
			intervalMs: 10000,
			signal: controller.signal,
			async runOnce() {
				calls++
				controller.abort()
			},
			onWait() { assert.fail('Must not schedule a wait after cancellation') },
			timing: {
				now: () => 0,
				wait() { assert.fail('Must not wait after cancellation') },
			},
		})
		assert.equal(calls, preAbort ? 0 : 1)
	}
})

test('watch scheduler cancels a native idle timer and prevents a subsequent run', async () => {
	const controller = new AbortController()
	let runs = 0
	let waits = 0
	await runWatchLoop({
		intervalMs: 10000,
		signal: controller.signal,
		async runOnce() { runs++ },
		onWait(ms) { assert.equal(ms, 10000) },
		timing: {
			now: () => 0,
			async wait(ms, signal) {
				waits++
				const pending = waitForWatchInterval(ms, signal)
				assert.equal(getEventListeners(signal, 'abort').length, 1)
				controller.abort()
				await pending
				assert.equal(getEventListeners(signal, 'abort').length, 0)
			},
		},
	})
	assert.equal(runs, 1)
	assert.equal(waits, 1)
})

test('watch native wait cleans abort listeners on timer completion and pre-abort', async () => {
	const controller = new AbortController()
	await waitForWatchInterval(1, controller.signal)
	assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
	controller.abort()
	await waitForWatchInterval(10000, controller.signal)
	assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
})
