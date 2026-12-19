import assert from 'node:assert/strict'

// Virtual time advances only when the test explicitly requests it.
// Flush promise continuations between timer callbacks using a real event-loop turn.
export function createClock() {
	let now = 0
	let sequence = 0
	let advancing = false
	const timers = new Map()
	function setTimeout(callback, delay = 0) {
		assert.ok(Number.isFinite(delay) && delay >= 0)
		const id = ++sequence
		timers.set(id, { at: now + delay, callback })
		return id
	}
	function clearTimeout(id) {
		timers.delete(id)
	}
	async function flush() {
		await new Promise(resolve => setImmediate(resolve))
	}
	async function advanceTo(target) {
		assert.ok(Number.isFinite(target) && target >= now)
		assert.ok(!advancing, 'concurrent clock advancement')
		advancing = true
		try {
			await flush()
			let iterations = 0
			while (true) {
				const next = [...timers].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0]
				if (!next || next[1].at > target) break
				assert.ok(++iterations <= 10000, 'virtual timer runaway')
				const [id, timer] = next
				now = timer.at
				timers.delete(id)
				timer.callback()
				await flush()
			}
			now = target
			await flush()
		} finally { advancing = false }
	}
	return { now: () => now, setTimeout, clearTimeout, advanceTo, flush, pending: () => timers.size }
}

export function createTransport(clock, scripts) {
	const requests = []
	const active = new Set()
	let cursor = 0
	function wait(delay, signal, ignoreAbort = false) {
		return new Promise((resolve, reject) => {
			let timer
			function cleanup() {
				clock.clearTimeout(timer)
				signal?.removeEventListener('abort', abort)
				active.delete(cleanup)
			}
			function abort() {
				cleanup()
				reject(signal.reason)
			}
			if (!ignoreAbort && signal?.aborted) return reject(signal.reason)
			active.add(cleanup)
			if (!ignoreAbort) signal?.addEventListener('abort', abort, { once: true })
			if (delay !== Infinity) timer = clock.setTimeout(() => { cleanup(); resolve() }, delay)
		})
	}
	async function fetch(url, options = {}) {
		const script = scripts[cursor]
		assert.ok(script, 'unexpected request: ' + url)
		cursor++
		const request = {
			url: String(url), method: options.method ?? 'GET',
			headers: new Headers(options.headers), redirect: options.redirect,
			bytes: options.body?.byteLength ?? 0, at: clock.now(),
			signal: options.signal, cancelled: 0, released: 0, delivered: 0,
		}
		requests.push(request)
		if (script.url !== undefined) assert.equal(request.url, script.url)
		if (script.method !== undefined) assert.equal(request.method, script.method)
		await wait(script.headersMs ?? 0, options.signal, script.ignoreAbort)
		if (script.error) throw script.error
		if (script.bodyless) {
			const status = script.status ?? 200
			return { status, ok: status >= 200 && status < 300, headers: new Headers(script.headers), body: null }
		}
		let index = 0
		let locked = false
		let ended = false
		let reading = false
		const bodyController = new AbortController()
		function forwardAbort() { bodyController.abort(options.signal.reason) }
		if (options.signal?.aborted) forwardAbort()
		else options.signal?.addEventListener('abort', forwardAbort, { once: true })
		function finish() {
			ended = true
			options.signal?.removeEventListener('abort', forwardAbort)
			active.delete(finish)
		}
		active.add(finish)
		function cancel() {
			request.cancelled++
			bodyController.abort(new Error('body cancelled'))
			finish()
			return Promise.resolve()
		}
		const status = script.status ?? 200
		return {
			status, ok: status >= 200 && status < 300,
			headers: new Headers(script.headers),
			body: {
				cancel() { assert.ok(!locked, 'body locked'); return cancel() },
				getReader() {
					assert.ok(!locked, 'body already locked')
					locked = true
					const lock = {}
					active.add(lock)
					let released = false
					return {
						async read() {
							assert.ok(!released, 'reader released')
							assert.ok(!reading, 'concurrent read unsupported')
							if (ended) return { done: true }
							const chunk = (script.chunks ?? [])[index++]
							if (!chunk) { finish(); return { done: true } }
							reading = true
							try {
								await wait(chunk.delayMs ?? 0, bodyController.signal)
								if (chunk.error) throw chunk.error
								const value = new Uint8Array(chunk.bytes)
								request.delivered += value.byteLength
								return { done: false, value }
							} finally { reading = false }
						},
						cancel() { assert.ok(!released, 'reader released'); return cancel() },
						releaseLock() {
							assert.ok(!released && !reading, 'reader released or read pending')
							released = true
							locked = false
							active.delete(lock)
							request.released++
						},
					}
				},
			},
		}
	}
	function assertClean() {
		assert.equal(active.size, 0, 'transport resources remain active')
		assert.equal(clock.pending(), 0, 'virtual timers remain active')
	}
	return { fetch, requests, assertClean, assertConsumed: () => assert.equal(cursor, scripts.length) }
}
