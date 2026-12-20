import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildQualityResult, idleQualityObservations, qualityEndpointCategories } from '../src/connection-quality.js'
import { legacyLatencySummary } from '../src/latency-probe.js'

const probeUrl = 'https://cdn.nflxvideo.net/probe?sig=secret%2Ftoken'
const probeMethod = 'range'
function raw(samples, failed = 0, discarded = 0, unsupported = false) {
	return { attempted: samples.length + failed + discarded, successful: samples.length, failed, discarded, samples, unsupported }
}
function phase(samples, extra = {}) {
	return { probeUrl, probeMethod, loadEndpoint: 'fast', observations: raw(samples), ...extra }
}
function build(stages, phases, metadata = {}) {
	return buildQualityResult({ stages, phases, probeEndpoint: 'fast', probeMethod, ...metadata })
}
const metricKeys = ['avgMs', 'minMs', 'maxMs', 'p50Ms', 'p95Ms', 'jitterMs']
function metrics(summary) {
	return Object.fromEntries(metricKeys.map(key => [key, summary[key]]))
}
function unavailable(summary) {
	assert.deepEqual(metricKeys.map(key => summary[key]), Array(6).fill(null))
	assert.equal(summary.attempted, summary.successful + summary.failed + summary.discarded)
}

test('contract worked examples give nearest-rank percentiles, MAD and signed deltas', () => {
	const result = build(['latency', 'download', 'upload'], {
		latency: phase([10, 11, 12, 13, 14]),
		download: phase([30, 38, 46]),
		upload: phase([5, 6, 7], { loadEndpoint: 'cloudflare' }),
	})
	assert.deepEqual(result, {
		version: 1, unit: 'ms', probeEndpoint: 'fast', probeMethod: 'range',
		idle: { status: 'ok', attempted: 5, successful: 5, failed: 0, discarded: 0, avgMs: 12, minMs: 10, maxMs: 14, p50Ms: 12, p95Ms: 14, jitterMs: 1.2 },
		download: { status: 'ok', attempted: 3, successful: 3, failed: 0, discarded: 0, avgMs: 38, minMs: 30, maxMs: 46, p50Ms: 38, p95Ms: 46, jitterMs: 5.33, loadEndpoint: 'fast', pathRelation: 'same-provider', latencyIncreaseMs: 26, deltaStatus: 'ok' },
		upload: { status: 'ok', attempted: 3, successful: 3, failed: 0, discarded: 0, avgMs: 6, minMs: 5, maxMs: 7, p50Ms: 6, p95Ms: 7, jitterMs: 0.67, loadEndpoint: 'cloudflare', pathRelation: 'different-provider', latencyIncreaseMs: -6, deltaStatus: 'ok' },
	})
})

test('nearest rank uses lower middle on even arrays and does not mutate samples', () => {
	const samples = Object.freeze([40, 10, 30, 20])
	const result = build(['latency'], { latency: phase(samples) })
	assert.deepEqual(metrics(result.idle), { avgMs: 25, minMs: 10, maxMs: 40, p50Ms: 20, p95Ms: 40, jitterMs: 10 })
	assert.deepEqual(samples, [40, 10, 30, 20])
})

test('large idle and loaded arrays use deterministic percentile ranks', () => {
	const idle = Array.from({ length: 100 }, (_, index) => 100 - index)
	const loaded = Array.from({ length: 64 }, (_, index) => 64 - index)
	const result = build(['latency', 'download'], { latency: phase(idle), download: phase(loaded) })
	assert.deepEqual(metrics(result.idle), { avgMs: 50.5, minMs: 1, maxMs: 100, p50Ms: 50, p95Ms: 95, jitterMs: 25 })
	assert.deepEqual(metrics(result.download), { avgMs: 32.5, minMs: 1, maxMs: 64, p50Ms: 32, p95Ms: 61, jitterMs: 16 })
	assert.equal(result.download.latencyIncreaseMs, -18)
})

test('ties, zero latency and outliers remain valid observations', () => {
	const result = build(['latency', 'download'], {
		latency: phase([0, 0, 0]),
		download: phase([1, 1, 1, 1, 101]),
	})
	assert.deepEqual(metrics(result.idle), { avgMs: 0, minMs: 0, maxMs: 0, p50Ms: 0, p95Ms: 0, jitterMs: 0 })
	assert.deepEqual(metrics(result.download), { avgMs: 21, minMs: 1, maxMs: 101, p50Ms: 1, p95Ms: 101, jitterMs: 32 })
	assert.equal(result.download.latencyIncreaseMs, 21)
})

test('fractional observations are rounded once and delta uses unrounded means', () => {
	const result = build(['latency', 'download', 'upload'], {
		latency: phase([10.004, 10.004, 10.004]),
		download: phase([10.006, 10.006, 10.006]),
		upload: phase([9.996, 9.996, 9.996]),
	})
	assert.equal(result.idle.avgMs, 10)
	assert.equal(result.download.avgMs, 10.01)
	assert.equal(result.download.latencyIncreaseMs, 0)
	assert.equal(result.upload.avgMs, 10)
	assert.equal(result.upload.latencyIncreaseMs, -0.01)
})

test('negative rounded zero is normalized for metrics and delta', () => {
	const result = build(['latency', 'download'], {
		latency: phase([0.004, 0.004, 0.004]), download: phase([-0, 0, 0]),
	})
	assert.equal(Object.is(result.download.latencyIncreaseMs, -0), false)
	assert.equal(result.download.latencyIncreaseMs, 0)
	assert.equal(Object.is(result.download.minMs, -0), false)
})

test('MAD uses the raw mean and percentile ordering survives rounding', () => {
	const { idle } = build(['latency'], { latency: phase([1.001, 1.004, 1.024]) })
	assert.deepEqual(metrics(idle), { avgMs: 1.01, minMs: 1, maxMs: 1.02, p50Ms: 1, p95Ms: 1.02, jitterMs: 0.01 })
})

test('zero attempts, all discarded, mixed failures and fewer than three successes are insufficient', () => {
	for (const observations of [raw([]), raw([], 0, 3), raw([], 1, 2), raw([10], 2), raw([10, 20], 2, 1)]) {
		const { download } = build(['download'], { download: phase([], { observations }) })
		assert.equal(download.status, 'insufficient')
		assert.equal(download.deltaStatus, 'no-idle')
		unavailable(download)
	}
})

test('all failed observations report failed rather than insufficient', () => {
	const { download } = build(['download'], { download: phase([], { observations: raw([], 4) }) })
	assert.equal(download.status, 'failed')
	unavailable(download)
})

test('unsupported takes priority over failed and preserves actual counts', () => {
	for (const observations of [raw([], 0, 0, true), raw([], 2, 0, true), raw([], 1, 3, true)]) {
		const { upload } = build(['latency', 'upload'], { latency: phase([1, 2, 3]), upload: phase([], { observations }) })
		assert.equal(upload.status, 'unsupported')
		assert.equal(upload.deltaStatus, 'insufficient-loaded')
		assert.equal(upload.latencyIncreaseMs, null)
		unavailable(upload)
	}
})

test('exactly three successes produce metrics despite failures and discarded attempts', () => {
	const { download } = build(['download'], { download: phase([], { observations: raw([1, 2, 3], 7, 5) }) })
	assert.equal(download.status, 'ok')
	assert.equal(download.attempted, 15)
	assert.equal(download.successful, 3)
	assert.equal(download.avgMs, 2)
})

test('idle-only and load-only partial results omit unselected stage fields', () => {
	const idle = build(['latency'], { latency: phase([1, 2, 3]), download: phase([2, 3, 4]) })
	assert.deepEqual(Object.keys(idle), ['version', 'unit', 'probeEndpoint', 'probeMethod', 'idle'])
	for (const stage of ['download', 'upload']) {
		const result = build([stage], { [stage]: phase([2, 3, 4]), latency: phase([1, 2, 3]) })
		assert.deepEqual(Object.keys(result), ['version', 'unit', 'probeEndpoint', 'probeMethod', stage])
		assert.equal(result[stage].deltaStatus, 'no-idle')
		assert.equal(result[stage].latencyIncreaseMs, null)
	}
})

test('supplied stage order determines whether idle can be the baseline', () => {
	const result = build(['download', 'latency', 'upload'], {
		download: phase([20, 30, 40]), latency: phase([1, 2, 3]), upload: phase([5, 6, 7]),
	})
	assert.equal(result.download.deltaStatus, 'idle-after-load')
	assert.equal(result.download.latencyIncreaseMs, null)
	assert.equal(result.upload.deltaStatus, 'ok')
	assert.equal(result.upload.latencyIncreaseMs, 4)
})

test('delta status priority follows contract even when several gates fail', () => {
	const phases = { latency: phase([1]), download: phase([], { probeUrl: 'https://other.invalid' }) }
	assert.equal(build(['download'], phases).download.deltaStatus, 'no-idle')
	assert.equal(build(['download', 'latency'], phases).download.deltaStatus, 'idle-after-load')
	assert.equal(build(['latency', 'download'], phases).download.deltaStatus, 'insufficient-idle')
	phases.latency = phase([1, 2, 3])
	assert.equal(build(['latency', 'download'], phases).download.deltaStatus, 'insufficient-loaded')
	phases.download = phase([1, 2, 3], { probeUrl: 'https://other.invalid' })
	assert.equal(build(['latency', 'download'], phases).download.deltaStatus, 'incomparable')
})

test('exact URL and method identity are required even for same endpoint categories', () => {
	for (const extra of [
		{ probeUrl: probeUrl.replace('%2F', '/') }, { probeUrl: 'https://other.invalid/probe' },
		{ probeMethod: 'head' }, { probeUrl: undefined }, { probeMethod: undefined },
	]) {
		const { download } = build(['latency', 'download'], { latency: phase([1, 2, 3]), download: phase([4, 5, 6], extra) })
		assert.equal(download.status, 'ok')
		assert.equal(download.deltaStatus, 'incomparable')
		assert.equal(download.latencyIncreaseMs, null)
	}
})

test('missing or invalid probe identity cannot establish a comparable delta', () => {
	for (const url of ['', 'not a URL', 'ftp://example.invalid/file']) {
		const { upload } = build(['latency', 'upload'], {
			latency: phase([1, 2, 3], { probeUrl: url }), upload: phase([4, 5, 6], { probeUrl: url }),
		})
		assert.equal(upload.deltaStatus, 'incomparable')
	}
})

test('custom probe and load categories do not prevent same-run comparable deltas', () => {
	for (const [observer, load] of [['custom', 'cloudflare'], ['fast', 'custom'], ['custom', 'custom']]) {
		const result = build(['latency', 'download'], {
			latency: phase([1, 2, 3]), download: phase([4, 5, 6], { loadEndpoint: load }),
		}, { probeEndpoint: observer })
		assert.equal(result.download.pathRelation, 'custom-or-unknown')
		assert.equal(result.download.latencyIncreaseMs, 3)
		assert.equal(result.download.deltaStatus, 'ok')
	}
})

test('endpoint categories use actual provider and overrides including Fast upload fallback', () => {
	assert.deepEqual(qualityEndpointCategories('fast'), { probeEndpoint: 'fast', download: 'fast', upload: 'cloudflare' })
	assert.deepEqual(qualityEndpointCategories('cloudflare'), { probeEndpoint: 'cloudflare', download: 'cloudflare', upload: 'cloudflare' })
	assert.deepEqual(qualityEndpointCategories('fast', { latencyUrl: probeUrl, uploadUrl: 'https://custom.invalid' }), { probeEndpoint: 'custom', download: 'fast', upload: 'custom' })
	assert.deepEqual(qualityEndpointCategories('cloudflare', { downloadUrl: 'https://custom.invalid' }), { probeEndpoint: 'cloudflare', download: 'custom', upload: 'cloudflare' })
})

test('quality result does not expose raw sample arrays, signed URLs or extra diagnostic fields', () => {
	const extra = { error: 'secret error', trace: probeUrl, samples: [100] }
	const result = build(['latency', 'download'], {
		latency: phase([1, 2, 3], extra), download: phase([4, 5, 6], extra),
	})
	const serialized = JSON.stringify(result)
	for (const secret of ['secret', 'nflxvideo.net', 'probeUrl', 'samples', 'trace', 'error', 'grade', 'packetLoss']) {
		assert.ok(!serialized.includes(secret))
	}
})

test('idle adapter preserves exact successes and legacy rounded latency', () => {
	const samples = [10.4, 20.2, 30.6]
	const latency = legacyLatencySummary(samples)
	const collected = { samples, latency, outcomes: [
		{ status: 'success', elapsedMs: 10.4 }, { status: 'timeout', elapsedMs: null },
		{ status: 'success', elapsedMs: 20.2 }, { status: 'failed', elapsedMs: null },
		{ status: 'success', elapsedMs: 30.6 },
	] }
	const observations = idleQualityObservations(collected)
	assert.deepEqual(observations, { attempted: 5, successful: 3, failed: 2, discarded: 0, samples })
	assert.notEqual(observations.samples, samples)
	const { idle } = build(['latency'], { latency: phase([], { observations }) })
	assert.equal(idle.status, 'ok')
	assert.equal(idle.avgMs, 20.4)
	assert.deepEqual(latency, { avg: 20, min: 10, max: 31, jitter: 7 })
})

test('one successful idle observation preserves legacy latency but has unavailable quality', () => {
	const collected = { samples: [2.75], outcomes: [{ status: 'success', elapsedMs: 2.75 }, { status: 'timeout' }], latency: legacyLatencySummary([2.75]) }
	const { idle } = build(['latency'], { latency: phase([], { observations: idleQualityObservations(collected) }) })
	assert.equal(idle.status, 'insufficient')
	unavailable(idle)
	assert.deepEqual(collected.latency, { avg: 3, min: 3, max: 3, jitter: 0 })
})

test('malformed observations fail without leaking input values or fabricating metrics', () => {
	for (const observations of [
		raw([NaN, 1, 2]), raw([Infinity]), raw([-1]), raw(['1']), raw(Array(3)),
		{ ...raw([1]), successful: 2 }, { ...raw([]), failed: -1 },
		{ ...raw([]), attempted: 1.5 }, raw([], 65), raw([1], 0, 0, true),
		{ ...raw([]), unsupported: 'true' }, { ...raw([]), samples: null },
	]) {
		assert.throws(() => build(['download'], { download: phase([], { observations }) }), {
			name: 'TypeError', message: 'Invalid internal quality observations',
		})
	}
	assert.throws(() => idleQualityObservations({ samples: [9], outcomes: [{ status: 'success', elapsedMs: 1 }] }), TypeError)
	assert.throws(() => idleQualityObservations({ samples: [], outcomes: [{ status: 'unknown' }] }), TypeError)
})

test('invalid stage or endpoint metadata rejects before building a result', () => {
	for (const stages of [[], ['latency', 'latency'], ['unknown'], Array(1)]) {
		assert.throws(() => build(stages, { latency: phase([1, 2, 3]) }), TypeError)
	}
	assert.throws(() => build(['latency'], {}), TypeError)
	assert.throws(() => build(['latency'], { latency: phase([1, 2, 3]) }, { probeEndpoint: probeUrl }), TypeError)
	assert.throws(() => build(['upload'], { upload: phase([1, 2, 3], { loadEndpoint: probeUrl }) }), TypeError)
	assert.throws(() => build(['latency'], { latency: phase([1, 2, 3]) }, { probeMethod: 'GET' }), TypeError)
	assert.throws(() => qualityEndpointCategories('unknown'), TypeError)
})

test('maximum finite repeated samples retain exact mean, zero MAD and zero delta', () => {
	const maximum = Number.MAX_VALUE
	for (const length of [3, 5, 64]) {
		const samples = Array(length).fill(maximum)
		const result = build(['latency', 'download'], {
			latency: phase(samples), download: phase(samples),
		})
		const expected = { avgMs: maximum, minMs: maximum, maxMs: maximum, p50Ms: maximum, p95Ms: maximum, jitterMs: 0 }
		assert.deepEqual(metrics(result.idle), expected)
		assert.deepEqual(metrics(result.download), expected)
		assert.equal(result.download.deltaStatus, 'ok')
		assert.equal(result.download.latencyIncreaseMs, 0)
		assert.deepEqual(JSON.parse(JSON.stringify(result)), result)
	}
})

test('overflowing sums and MAD remain finite for mixed extreme observations', () => {
	const maximum = Number.MAX_VALUE
	const result = build(['latency', 'download'], {
		latency: phase([0, 0, maximum, maximum]),
		download: phase([0, maximum, maximum]),
	})
	assert.deepEqual(metrics(result.idle), {
		avgMs: maximum / 2, minMs: 0, maxMs: maximum,
		p50Ms: 0, p95Ms: maximum, jitterMs: maximum / 2,
	})
	assert.ok(Math.abs(result.download.avgMs / maximum - 2 / 3) <= Number.EPSILON)
	assert.ok(Math.abs(result.download.jitterMs / maximum - 4 / 9) <= Number.EPSILON)
	assert.ok(Math.abs(result.download.latencyIncreaseMs / maximum - 1 / 6) <= Number.EPSILON)
	assert.equal(result.download.deltaStatus, 'ok')
	assert.deepEqual(JSON.parse(JSON.stringify(result)), result)
})

test('extreme signed deltas remain finite in both directions', () => {
	const maximum = Number.MAX_VALUE
	for (const [idle, loaded, expected] of [[0, maximum, maximum], [maximum, 0, -maximum]]) {
		const { download } = build(['latency', 'download'], {
			latency: phase([idle, idle, idle]), download: phase([loaded, loaded, loaded]),
		})
		assert.equal(download.deltaStatus, 'ok')
		assert.equal(download.latencyIncreaseMs, expected)
		assert.equal(JSON.parse(JSON.stringify(download)).latencyIncreaseMs, expected)
	}
})

test('large finite cent rounding preserves representable values and constant jitter', () => {
	// Adjacent binary64 values here are more than one cent apart.
	const sample = 2 ** 46 + 0.015625
	const { idle } = build(['latency'], { latency: phase([sample, sample, sample]) })
	assert.deepEqual(metrics(idle), {
		avgMs: sample, minMs: sample, maxMs: sample,
		p50Ms: sample, p95Ms: sample, jitterMs: 0,
	})
})

test('extreme and ordinary finite inputs keep means and ranks inside their bounds', () => {
	for (const size of [3, 7, 19, 64, 100]) {
		const samples = Array.from({ length: size }, (_, index) =>
			index % 3 === 0 ? Number.MAX_VALUE : index % 3 === 1 ? Number.MIN_VALUE : 1e308)
		const result = build(['latency'], { latency: phase(samples) })
		const summary = result.idle
		assert.equal(summary.status, 'ok')
		assert.ok(Object.values(metrics(summary)).every(Number.isFinite))
		for (const value of [summary.avgMs, summary.p50Ms, summary.p95Ms]) {
			assert.ok(value >= summary.minMs && value <= summary.maxMs)
		}
		assert.ok(summary.p50Ms <= summary.p95Ms)
		assert.ok(summary.jitterMs >= 0)
		assert.deepEqual(JSON.parse(JSON.stringify(result)), result)
	}
})
