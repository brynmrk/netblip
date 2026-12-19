import { test } from 'node:test'
import assert from 'node:assert/strict'
import { measureAdaptiveDownload } from '../src/adaptive-download.js'
import { measureAdaptiveUpload } from '../src/adaptive-upload.js'
import { createClock, createTransport } from './fixtures/simulated-network.js'

function setup(stage, scripts, options = {}) {
	const clock = createClock()
	const transport = createTransport(clock, scripts)
	const measure = stage === 'download' ? measureAdaptiveDownload : measureAdaptiveUpload
	const result = measure('https://example.invalid/signed?token=fixture', {
		durationMs: 250, warmupDurationMs: 100, ...options,
	}, { ...clock, fetch: transport.fetch })
	result.catch(() => {})
	return { clock, transport, result }
}

test('download excludes warmup bytes and elapsed time but shares byte budget', async () => {
	const { clock, transport, result } = setup('download', [
		{ chunks: [{ bytes: 1000, delayMs: 50 }, { bytes: 9999, delayMs: 100 }] },
		{ chunks: [{ bytes: 3000, delayMs: 50 }] },
	], { maxDownloadBytes: 3000 })
	await clock.advanceTo(150)
	assert.equal(await result, 0.32)
	assert.equal(transport.requests[1].at, 100)
	transport.assertClean()
})

test('upload excludes warmup acknowledgement and reserves interrupted attempts', async () => {
	const { clock, transport, result } = setup('upload', [
		{ headersMs: 50 }, { headersMs: Infinity }, { headersMs: 50 },
	], { maxUploadBytes: 800000 })
	await clock.advanceTo(150)
	assert.equal(await result, 2.17)
	assert.deepEqual(transport.requests.map(r => r.bytes), [262144, 524288, 13568])
	transport.assertClean()
})

for (const stage of ['download', 'upload']) {
	test(stage + ' warmup-only budget exhaustion rejects', async () => {
		const { clock, transport, result } = setup(stage, [{ headersMs: 10, chunks: [{ bytes: 1 }] }], { maxDownloadBytes: 1, maxUploadBytes: 1 })
		const rejected = assert.rejects(result, { code: 'NETBLIP_NO_SAMPLE', stage })
		await clock.advanceTo(10)
		await rejected
		transport.assertClean()
	})

	test(stage + ' shares request cap across phases', async () => {
		const scripts = Array.from({ length: 128 }, () => ({ headersMs: 1, chunks: [{ bytes: 1 }] }))
		const { clock, transport, result } = setup(stage, scripts, { warmupDurationMs: 50, maxUploadProbeBytes: 1 })
		await clock.advanceTo(128)
		assert.equal(await result, 0.01)
		assert.equal(transport.requests.length, 128)
		transport.assertClean()
	})

	test(stage + ' rejects invalid warmup limits before dispatch', async () => {
		const { transport, result } = setup(stage, [], { timeoutMs: 350 })
		await assert.rejects(result, RangeError)
		transport.assertClean()
	})

	test(stage + ' external abort during warmup prevents measurement', async () => {
		const controller = new AbortController()
		const { clock, transport, result } = setup(stage, [{ headersMs: Infinity }], { signal: controller.signal })
		const rejected = assert.rejects(result, { code: 'NETBLIP_ABORTED', stage })
		await clock.advanceTo(50)
		controller.abort()
		await rejected
		assert.equal(transport.requests.length, 1)
		transport.assertClean()
	})

	test(stage + ' noncooperative warmup cannot overlap measured request', async () => {
		const { clock, transport, result } = setup(stage, [{ headersMs: 500, ignoreAbort: true }], { timeoutMs: 400 })
		const rejected = assert.rejects(result, { code: 'NETBLIP_TIMEOUT', stage })
		await clock.advanceTo(400)
		await rejected
		assert.equal(transport.requests.length, 1)
		await clock.advanceTo(500)
		transport.assertClean()
	})

	test(stage + ' unexpected warmup failure rejects entire stage', async () => {
		const { clock, transport, result } = setup(stage, [{ status: 503 }])
		const rejected = assert.rejects(result, /Invalid adaptive download response|Upload probe failed/)
		await clock.advanceTo(0)
		await rejected
		transport.assertClean()
	})
}
