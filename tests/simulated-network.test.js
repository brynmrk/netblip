import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createClock, createTransport } from './fixtures/simulated-network.js'

test('virtual timers preserve deadline order and cancellation', async () => {
	const clock = createClock()
	const events = []
	clock.setTimeout(() => events.push(clock.now()), 5)
	clock.clearTimeout(clock.setTimeout(() => assert.fail('cancelled timer'), 3))
	clock.setTimeout(() => events.push('second'), 5)
	await clock.advanceTo(10)
	assert.deepEqual(events, [5, 'second'])
	assert.equal(clock.now(), 10)
	assert.equal(clock.pending(), 0)
})

test('scripted stream delivers short and oversized chunks at exact virtual times', async () => {
	const clock = createClock()
	const transport = createTransport(clock, [{ url: 'https://example.invalid/signed?token=fixture', headersMs: 10, chunks: [{ bytes: 2, delayMs: 20 }, { bytes: 100, delayMs: 30 }] }])
	const pending = transport.fetch('https://example.invalid/signed?token=fixture')
	await clock.advanceTo(10)
	const reader = (await pending).body.getReader()
	const first = reader.read()
	await clock.advanceTo(30)
	assert.equal((await first).value.byteLength, 2)
	const second = reader.read()
	await clock.advanceTo(60)
	assert.equal((await second).value.byteLength, 100)
	assert.deepEqual(await reader.read(), { done: true })
	reader.releaseLock()
	assert.equal(transport.requests[0].delivered, 102)
	transport.assertConsumed()
	transport.assertClean()
})

test('stalled headers reject on cancellation without real time delays', async () => {
	const clock = createClock()
	const transport = createTransport(clock, [{ headersMs: Infinity }])
	const controller = new AbortController()
	const pending = transport.fetch('https://example.invalid', { signal: controller.signal })
	const reason = new Error('deadline')
	const rejected = assert.rejects(pending, error => error === reason)
	clock.setTimeout(() => controller.abort(reason), 50)
	await clock.advanceTo(50)
	await rejected
	transport.assertClean()
})

test('stalled body cancellation releases pending reads', async () => {
	const clock = createClock()
	const transport = createTransport(clock, [{ chunks: [{ bytes: 10, delayMs: Infinity }] }])
	const pending = transport.fetch('https://example.invalid')
	await clock.advanceTo(0)
	const reader = (await pending).body.getReader()
	const read = reader.read()
	const rejected = assert.rejects(read, /body cancelled/)
	await reader.cancel()
	await rejected
	reader.releaseLock()
	assert.equal(transport.requests[0].cancelled, 1)
	assert.equal(transport.requests[0].released, 1)
	transport.assertClean()
})

test('upload records attempted bytes independently of HTTP acknowledgement', async () => {
	const clock = createClock()
	const transport = createTransport(clock, [{ method: 'POST', status: 503 }, { method: 'POST', status: 204, headersMs: 25 }])
	const first = transport.fetch('https://example.invalid', { method: 'POST', body: new Uint8Array(256) })
	await clock.advanceTo(0)
	const failed = await first
	assert.equal(failed.ok, false)
	await failed.body.cancel()
	const second = transport.fetch('https://example.invalid', { method: 'POST', body: new Uint8Array(512) })
	await clock.advanceTo(25)
	const acknowledged = await second
	assert.equal(acknowledged.ok, true)
	await acknowledged.body.cancel()
	assert.deepEqual(transport.requests.map(request => request.bytes), [256, 512])
	transport.assertConsumed()
	transport.assertClean()
})

test('late uncooperative response can be observed and cleaned up', async () => {
	const clock = createClock()
	const transport = createTransport(clock, [{ headersMs: 100, ignoreAbort: true }])
	const controller = new AbortController()
	const pending = transport.fetch('https://example.invalid', { signal: controller.signal })
	clock.setTimeout(() => controller.abort(), 10)
	await clock.advanceTo(10)
	assert.equal(controller.signal.aborted, true)
	await clock.advanceTo(100)
	await (await pending).body.cancel()
	transport.assertClean()
})

test('script exposes protocol failures and rejects unexpected requests', async () => {
	const clock = createClock()
	const transport = createTransport(clock, [{ status: 302, headers: { location: '/other', 'content-encoding': 'gzip' } }])
	const pending = transport.fetch('https://example.invalid', { redirect: 'error' })
	await clock.advanceTo(0)
	const response = await pending
	assert.equal(response.status, 302)
	assert.equal(response.headers.get('content-encoding'), 'gzip')
	assert.equal(transport.requests[0].redirect, 'error')
	await response.body.cancel()
	transport.assertConsumed()
	transport.assertClean()
	await assert.rejects(transport.fetch('https://example.invalid'), /unexpected request/)
})

test('scripted transport and body failures are observable', async () => {
	const clock = createClock()
	const transport = createTransport(clock, [{ error: new Error('headers failed') }, { chunks: [{ error: new Error('read failed') }] }])
	const first = assert.rejects(transport.fetch('https://example.invalid'), /headers failed/)
	await clock.advanceTo(0)
	await first
	const pending = transport.fetch('https://example.invalid')
	await clock.advanceTo(0)
	const reader = (await pending).body.getReader()
	const read = assert.rejects(reader.read(), /read failed/)
	await clock.advanceTo(0)
	await read
	await reader.cancel()
	reader.releaseLock()
	transport.assertConsumed()
	transport.assertClean()
})

test('cleanup detects unreleased readers and stale readers cannot access a new lock', async () => {
	const clock = createClock()
	const transport = createTransport(clock, [{}])
	const pending = transport.fetch('https://example.invalid')
	await clock.advanceTo(0)
	const body = (await pending).body
	const reader = body.getReader()
	assert.deepEqual(await reader.read(), { done: true })
	assert.throws(() => transport.assertClean(), /resources remain active/)
	reader.releaseLock()
	const next = body.getReader()
	await assert.rejects(reader.read(), /reader released/)
	assert.throws(() => reader.releaseLock(), /reader released/)
	next.releaseLock()
	transport.assertClean()
})

test('concurrent clock advancement is rejected without moving time backwards', async () => {
	const clock = createClock()
	const first = clock.advanceTo(10)
	await assert.rejects(clock.advanceTo(5), /concurrent clock advancement/)
	await first
	assert.equal(clock.now(), 10)
})
