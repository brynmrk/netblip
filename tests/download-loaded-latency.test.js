import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createClock, createTransport } from './fixtures/simulated-network.js'
import { createLatencyProbeRunner } from '../src/latency-probe.js'
import { measureAdaptiveDownload } from '../src/adaptive-download.js'

const downloadUrl = 'https://example.invalid/download?token=fixture'
const probeUrl = 'https://cdn.nflxvideo.net/file?sig=abc%2Fdef'
const head = { bodyless: true, headersMs: 5 }

function setup(loadScripts, probeScripts, overrides = {}, quality = {}) {
	const clock = createClock()
	const load = createTransport(clock, loadScripts)
	const probes = createTransport(clock, probeScripts)
	const runner = createLatencyProbeRunner({ ...clock, fetch: probes.fetch })
	const result = measureAdaptiveDownload(downloadUrl, {
		durationMs: 250, timeoutMs: 1000, maxDownloadBytes: 1000000,
		...overrides,
		loadedLatency: { runner, url: 'https://example.invalid/ping', sampleIntervalMs: 100, ...quality },
	}, { ...clock, fetch: load.fetch })
	result.catch(() => {})
	return { clock, load, probes, runner, result }
}

function clean({ load, probes, runner }) {
	assert.equal(runner.busy, false)
	load.assertConsumed()
	probes.assertConsumed()
	load.assertClean()
	probes.assertClean()
}

test('download samples only after positive payload and separates probe bytes', async () => {
	const state = setup([{ url: downloadUrl, chunks: [
		{ bytes: 0, delayMs: 10 }, { bytes: 500000, delayMs: 20 }, { bytes: 500000, delayMs: 190 },
	] }], Array.from({ length: 2 }, () => ({
		url: probeUrl, method: 'GET', status: 206, headers: { 'content-range': 'bytes 0-0/100' }, chunks: [{ bytes: 1, delayMs: 5 }],
	})), {}, { url: probeUrl })
	await state.clock.advanceTo(220)
	assert.deepEqual(await state.result, {
		mbps: 36.36, loaded: { attempted: 2, successful: 2, failed: 0, discarded: 0, samples: [5, 5] },
	})
	assert.deepEqual(state.probes.requests.map(r => r.at), [30, 130])
	assert.ok(state.probes.requests.every(r => r.headers.get('range') === 'bytes=0-0' && r.headers.get('accept-encoding') === 'identity'))
	assert.equal(state.load.requests[0].delivered, 1000000)
	clean(state)
})

test('first chunk exhausting byte budget dispatches no latency probe', async () => {
	const state = setup([{ chunks: [{ bytes: 1000000, delayMs: 10 }] }], [])
	await state.clock.advanceTo(10)
	assert.deepEqual(await state.result, { mbps: 800, loaded: { attempted: 0, successful: 0, failed: 0, discarded: 0, samples: [] } })
	clean(state)
})

test('stalled download remains eligible but stops at phase deadline', async () => {
	const state = setup([{ chunks: [{ bytes: 500000, delayMs: 20 }, { bytes: 1, delayMs: Infinity }] }], [head, head, { headersMs: Infinity }])
	await state.clock.advanceTo(250)
	assert.deepEqual(await state.result, { mbps: 16, loaded: { attempted: 3, successful: 2, failed: 0, discarded: 1, samples: [5, 5] } })
	assert.deepEqual(state.probes.requests.map(r => r.at), [20, 120, 220])
	clean(state)
})

test('warmup and inter-request headers never dispatch probes', async () => {
	const state = setup([
		{ chunks: [{ bytes: 100000, delayMs: 10 }, { bytes: 1, delayMs: Infinity }] },
		{ headersMs: 20, chunks: [{ bytes: 100000, delayMs: 10 }] },
		{ headersMs: 150, chunks: [{ bytes: 100000, delayMs: 10 }, { bytes: 1, delayMs: Infinity }] },
	], [head, head], { warmupDurationMs: 50, durationMs: 350 })
	await state.clock.advanceTo(400)
	const result = await state.result
	assert.deepEqual(state.probes.requests.map(r => r.at), [80, 240])
	assert.deepEqual(result.loaded, { attempted: 2, successful: 1, failed: 0, discarded: 1, samples: [5] })
	clean(state)
})

test('stage-wide request cap is retained across active windows', async () => {
	const state = setup([
		{ chunks: [{ bytes: 100000, delayMs: 10 }, { bytes: 100000, delayMs: 120 }] },
		{ chunks: [{ bytes: 100000, delayMs: 20 }, { bytes: 700000, delayMs: 80 }] },
	], [head], {}, { maxProbesPerStage: 1 })
	await state.clock.advanceTo(250)
	assert.deepEqual((await state.result).loaded, { attempted: 1, successful: 1, failed: 0, discarded: 0, samples: [5] })
	clean(state)
})

test('probe failure does not interrupt goodput or consume throughput bytes', async () => {
	const state = setup([{ chunks: [{ bytes: 500000, delayMs: 20 }, { bytes: 500000, delayMs: 200 }] }], [
		{ status: 503, bodyless: true, headersMs: 5 }, head,
	])
	await state.clock.advanceTo(220)
	assert.deepEqual(await state.result, { mbps: 36.36, loaded: { attempted: 2, successful: 1, failed: 1, discarded: 0, samples: [5] } })
	clean(state)
})

test('late response after exhaustion is discarded without delaying download', async () => {
	const state = setup([{ chunks: [{ bytes: 500000, delayMs: 10 }, { bytes: 500000, delayMs: 20 }] }], [{ headersMs: 200, ignoreAbort: true }])
	await state.clock.advanceTo(30)
	const result = await state.result
	assert.deepEqual(result.loaded, { attempted: 1, successful: 0, failed: 0, discarded: 1, samples: [] })
	assert.equal(state.runner.busy, true)
	await state.clock.advanceTo(210)
	assert.equal(state.probes.requests[0].cancelled, 1)
	assert.deepEqual(result.loaded, { attempted: 1, successful: 0, failed: 0, discarded: 1, samples: [] })
	clean(state)
})

test('caller abort cancels active quality work and retains download error', async () => {
	const controller = new AbortController()
	const state = setup([{ chunks: [{ bytes: 500000, delayMs: 10 }, { bytes: 1, delayMs: Infinity }] }], [{ headersMs: Infinity }], { signal: controller.signal })
	const rejected = assert.rejects(state.result, { code: 'NETBLIP_ABORTED', stage: 'download' })
	state.clock.setTimeout(() => controller.abort(), 50)
	await state.clock.advanceTo(50)
	await rejected
	clean(state)
})

test('read failure cancels probe and rejects original throughput failure', async () => {
	const state = setup([{ chunks: [{ bytes: 100, delayMs: 10 }, { error: new Error('load failure'), delayMs: 20 }] }], [{ headersMs: Infinity }])
	const rejected = assert.rejects(state.result, /load failure/)
	await state.clock.advanceTo(30)
	await rejected
	clean(state)
})

test('quality-disabled path retains scalar result and request count', async () => {
	const clock = createClock()
	const load = createTransport(clock, [{ chunks: [{ bytes: 500000, delayMs: 20 }, { bytes: 500000, delayMs: 200 }] }])
	const result = measureAdaptiveDownload(downloadUrl, { durationMs: 250, maxDownloadBytes: 1000000 }, { ...clock, fetch: load.fetch })
	await clock.advanceTo(220)
	assert.equal(await result, 36.36)
	assert.equal(load.requests.length, 1)
	load.assertConsumed()
	load.assertClean()
})

test('invalid quality options reject before network activity', async () => {
	const state = setup([], [], {}, { sampleIntervalMs: 99 })
	await assert.rejects(state.result, RangeError)
	clean(state)
})
