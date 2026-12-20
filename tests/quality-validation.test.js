import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shortNativeRuns, cancelNativeLoadedProbe, nativeDeadlineParity,
	nativeUploadAcknowledgementWindow, validateQualityResult } from '../scripts/quality-validation.mjs'

test('native quality repeated short loads drain requests and retain bounded counters', { timeout: 20000 }, async () => {
	const result = await shortNativeRuns(4)
	assert.equal(result.samples.length, 4)
	assert.ok(result.samples.every(sample => sample.pendingResponses === 0))
	assert.equal(result.serverSocketsAfterClose, 0)
	for (const sample of [result.before, ...result.samples, result.afterSocketClose]) {
		assert.ok(Number.isFinite(sample.rss) && sample.rss > 0)
		assert.ok(Number.isFinite(sample.heapUsed) && sample.heapUsed > 0)
		assert.ok(Object.values(sample.resources).every(value => Number.isSafeInteger(value) && value >= 0))
	}
})

test('native quality cancellation during a loaded probe drains both lanes without history', { timeout: 15000 }, async () => {
	const result = await cancelNativeLoadedProbe()
	assert.equal(result.cancelled, true)
	assert.equal(result.pendingResponses, 0)
})

test('native quality and disabled stalled probes share the hard stage deadline', { timeout: 15000 }, async () => {
	const result = await nativeDeadlineParity()
	assert.deepEqual(result.results.map(item => [item.enabled, item.timeoutMs]), [[false, 250], [true, 250]])
	assert.equal(result.pendingResponses, 0)
})

test('native quality upload does not keep dispatching during delayed acknowledgement', { timeout: 15000 }, async () => {
	const result = await nativeUploadAcknowledgementWindow()
	assert.equal(result.quality.deltaStatus, 'no-idle')
	assert.equal(result.pendingResponses, 0)
})

test('live quality evidence validator rejects malformed, secret-bearing and contradictory results', () => {
	const valid = { unit: 'Mbps', provider: 'cloudflare', latency: { avg: 10 },
		quality: { version: 1, unit: 'ms', probeEndpoint: 'cloudflare', probeMethod: 'head',
			idle: { status: 'ok', attempted: 3, successful: 3, failed: 0, discarded: 0,
				avgMs: 10, minMs: 10, maxMs: 10, p50Ms: 10, p95Ms: 10, jitterMs: 0 } } }
	const opts = { stages: ['latency'], probeEndpoint: 'cloudflare', probeMethod: 'head' }
	assert.equal(validateQualityResult(valid, opts), valid.quality)
	for (const mutate of [
		row => { row.quality.probeUrl = 'https://private.invalid' },
		row => { row.quality.idle.samples = [10, 10, 10] },
		row => { row.quality.idle.failed = 1 },
		row => { row.quality.idle.status = 'insufficient' },
		row => { row.quality.idle.avgMs = NaN },
		row => { row.quality.idle.p50Ms = 11 },
		row => { row.quality.probeEndpoint = 'custom' },
	]) {
		const malformed = structuredClone(valid)
		mutate(malformed)
		assert.throws(() => validateQualityResult(malformed, opts))
	}
})
