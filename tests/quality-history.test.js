import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { computeTrends, selectHistoryCohort, watchHistorySummary, loadHistory } from '../src/history.js'
import { formatQualityTrends } from '../src/quality-output.js'
import { aggregateQualityHistory } from '../src/quality-history.js'

function phase(avgMs = 10, successful = 3) {
	return { status: 'ok', attempted: successful, successful, failed: 0, discarded: 0,
		avgMs, minMs: avgMs, maxMs: avgMs, p50Ms: avgMs, p95Ms: avgMs, jitterMs: 0 }
}
function load(avgMs = 20, idle = 10, successful = 3) {
	return { ...phase(avgMs, successful), loadEndpoint: 'cloudflare', pathRelation: 'same-provider',
		deltaStatus: 'ok', latencyIncreaseMs: avgMs - idle }
}
function entry(idle = 10, download = 20, upload = 5, successful = 3) {
	return {
		timestamp: '2026-12-01T00:00:00.000Z', download: 100, upload: 50, latency: { avg: idle }, provider: 'cloudflare', unit: 'Mbps',
		methodology: { mode: 'adaptive', version: 2, provider: 'cloudflare', durationMs: 5000, warmupDurationMs: 0,
			maxDownloadBytes: 52428800, maxUploadBytes: 20971520, maxUploadProbeBytes: 8388608, latencySamples: 100,
			endpoints: { latency: 'cloudflare', download: 'cloudflare', upload: 'cloudflare' },
			connectionQuality: { version: 1, enabled: true, sampleIntervalMs: 250, probeTimeoutMs: 1000,
				maxProbesPerStage: 64, minimumSuccessfulSamples: 3, probeMethod: 'head', probeEndpoint: 'cloudflare',
				pathRelations: { download: 'same-provider', upload: 'same-provider' } } },
		quality: { version: 1, unit: 'ms', probeEndpoint: 'cloudflare', probeMethod: 'head',
			idle: phase(idle, successful), download: load(download, idle, successful), upload: load(upload, idle, successful) },
	}
}
function legacy() {
	const { quality, methodology, ...rest } = entry()
	return rest
}
function adaptive() {
	const { quality, ...rest } = entry()
	delete rest.methodology.connectionQuality
	rest.methodology.version = 1
	return rest
}
function custom() {
	const result = entry()
	result.methodology.endpoints.latency = 'custom'
	result.methodology.connectionQuality.probeEndpoint = 'custom'
	result.quality.probeEndpoint = 'custom'
	for (const stage of ['download', 'upload']) {
		result.methodology.connectionQuality.pathRelations[stage] = 'custom-or-unknown'
		result.quality[stage].pathRelation = 'custom-or-unknown'
	}
	return result
}
function fast() {
	const result = entry()
	result.provider = result.methodology.provider = 'fast'
	result.methodology.endpoints.latency = result.methodology.endpoints.download = 'fast'
	result.methodology.connectionQuality.probeEndpoint = result.quality.probeEndpoint = 'fast'
	result.methodology.connectionQuality.probeMethod = result.quality.probeMethod = 'range'
	result.methodology.connectionQuality.pathRelations.upload = 'different-provider'
	result.quality.download.loadEndpoint = 'fast'
	result.quality.upload.pathRelation = 'different-provider'
	return result
}

test('quality history isolates mixed fixed, adaptive and version-2 records in both directions', () => {
	const fixed = legacy(), v1 = adaptive(), first = entry(), latest = entry(12, 22, 7)
	assert.deepEqual(selectHistoryCohort([fixed, first, v1, latest]), [first, latest])
	assert.deepEqual(selectHistoryCohort([first, fixed, latest, v1]), [v1])
	assert.deepEqual(selectHistoryCohort([fixed, v1, latest, fixed]), [fixed, fixed])
	for (const rows of [[fixed], [v1], [first, fixed], [first, v1]]) {
		assert.equal(Object.hasOwn(computeTrends(rows), 'quality'), false)
	}
})

test('quality cohorts include every effective adaptive setting and quality limit', () => {
	const latest = entry()
	const different = []
	for (const [key, value] of Object.entries({ durationMs: 6000, warmupDurationMs: 500,
		maxDownloadBytes: 10000, maxUploadBytes: 10000000, maxUploadProbeBytes: 1000, latencySamples: 50 })) {
		const other = entry()
		other.methodology[key] = value
		different.push(other)
	}
	for (const [key, value] of Object.entries({ sampleIntervalMs: 100, probeTimeoutMs: 500, maxProbesPerStage: 32 })) {
		const other = entry()
		other.methodology.connectionQuality[key] = value
		different.push(other)
	}
	assert.deepEqual(selectHistoryCohort([...different, latest]), [latest])
})

test('custom and Fast quality histories are singleton cohorts with honest path relation', () => {
	for (const factory of [custom, fast]) {
		const first = factory(), latest = factory()
		assert.deepEqual(selectHistoryCohort([first, latest]), [latest])
		const result = computeTrends([first, latest])
		assert.equal(result.count, 1)
		assert.equal(result.quality.upload.deltaCount, 1)
		assert.equal(result.quality.upload.pathRelation, latest.quality.upload.pathRelation)
	}
})

test('quality cohort key is independent of JSON property order', () => {
	const first = entry(), latest = entry()
	latest.methodology = Object.fromEntries(Object.entries(latest.methodology).reverse())
	latest.methodology.connectionQuality = Object.fromEntries(Object.entries(latest.methodology.connectionQuality).reverse())
	assert.deepEqual(selectHistoryCohort([first, latest]), [first, latest])
})

test('unknown and malformed quality methodology isolates rather than contaminating cohorts', () => {
	const good = entry()
	const mutations = [
		e => { e.methodology.version = 3 }, e => { delete e.methodology.connectionQuality },
		e => { e.methodology.connectionQuality.version = 2 }, e => { e.methodology.connectionQuality.enabled = false },
		e => { e.methodology.connectionQuality.minimumSuccessfulSamples = 2 },
		e => { e.methodology.connectionQuality.maxProbesPerStage = '64' },
		e => { e.methodology.connectionQuality.probeTimeoutMs = 0 },
		e => { e.methodology.connectionQuality.sampleIntervalMs = 99 },
		e => { e.methodology.connectionQuality.probeMethod = 'range' },
		e => { e.methodology.connectionQuality.pathRelations.download = 'different-provider' },
		e => { e.methodology.endpoints.upload = 'fast' },
		e => { e.methodology.provider = 'fast' },
		e => { e.methodology.maxUploadProbeBytes = e.methodology.maxUploadBytes + 1 },
		e => { e.methodology.connectionQuality.probeUrl = 'https://private.invalid' },
		e => { delete e.quality }, e => { e.quality.version = 2 },
		e => { e.quality.unit = 'Mbps' }, e => { e.quality.probeEndpoint = 'custom' },
		e => { delete e.methodology }, e => { e.methodology = { mode: 'fixed' } },
	]
	for (const mutate of mutations) {
		const bad = entry()
		mutate(bad)
		assert.deepEqual(selectHistoryCohort([good, bad]), [bad])
		assert.equal(computeTrends([good, bad]).quality, undefined)
		assert.deepEqual(selectHistoryCohort([bad, good]), [good])
		const fixed = legacy()
		assert.deepEqual(selectHistoryCohort([bad, fixed]), [fixed])
	}
})

test('quality trends use equal-run means rather than weighting by successful samples', () => {
	const first = entry(10, 20, 5, 3), latest = entry(30, 40, 20, 64)
	const result = computeTrends([first, latest])
	assert.equal(result.count, 2)
	assert.deepEqual(result.quality.idle, { count: 2, avgMs: 20, minMs: 20, maxMs: 20, p50Ms: 20, p95Ms: 20, jitterMs: 0 })
	assert.equal(result.quality.download.avgMs, 30)
	assert.equal(result.quality.download.p95Ms, 30)
	assert.equal(result.quality.download.latencyIncreaseMs, 10)
	assert.equal(result.quality.upload.latencyIncreaseMs, -7.5)
	assert.equal(result.quality.upload.deltaCount, 2)
	assert.equal(Object.hasOwn(result.quality.download, 'trend'), false)
	assert.equal(Object.hasOwn(result.quality, 'grade'), false)
})

test('quality aggregate averages each reported metric without pooling or rounding again', () => {
	const first = entry(), latest = entry()
	first.quality.idle = { ...phase(10), minMs: 2, maxMs: 21, p50Ms: 9, p95Ms: 21, jitterMs: 3.12 }
	latest.quality.idle = { ...phase(12), minMs: 5, maxMs: 27, p50Ms: 11, p95Ms: 25, jitterMs: 4.13 }
	assert.deepEqual(computeTrends([first, latest]).quality.idle, {
		count: 2, avgMs: 11, minMs: 3.5, maxMs: 24, p50Ms: 10, p95Ms: 23, jitterMs: 3.625,
	})
})

test('malformed phase excludes all of its fields and only dependent deltas', () => {
	const mutations = [
		p => { p.status = 'unknown' }, p => { p.successful = 2 }, p => { p.attempted = 4 },
		p => { p.failed = -1 }, p => { p.discarded = 0.5 }, p => { p.successful = '3' },
		p => { p.attempted = p.successful = 65 }, p => { p.avgMs = NaN },
		p => { p.p95Ms = Infinity }, p => { p.jitterMs = -1 }, p => { p.minMs = 21 },
		p => { p.maxMs = 19 }, p => { p.p50Ms = 21 }, p => { p.p95Ms = 19 },
		p => { p.minMs = 10; p.maxMs = 30; p.p50Ms = 22; p.p95Ms = 21 },
		p => { delete p.jitterMs }, p => { p.loadEndpoint = 'fast' },
		p => { p.pathRelation = 'different-provider' }, p => { p.avgMs = '20' },
	]
	for (const mutate of mutations) {
		const good = entry(), bad = entry()
		mutate(bad.quality.download)
		const q = computeTrends([good, bad]).quality
		assert.equal(q.idle.count, 2)
		assert.equal(q.download.count, 1)
		assert.equal(q.download.avgMs, 20)
		assert.equal(q.download.deltaCount, 1)
		assert.equal(q.upload.deltaCount, 2)
	}
})

test('zero valid observations yield null for all metrics and deltas', () => {
	const row = entry()
	for (const [stage, status] of [['idle', 'insufficient'], ['download', 'failed'], ['upload', 'unsupported']]) {
		row.quality[stage].status = status
	}
	const q = computeTrends([row]).quality
	for (const stage of ['idle', 'download', 'upload']) {
		assert.equal(q[stage].count, 0)
		for (const key of ['avgMs', 'minMs', 'maxMs', 'p50Ms', 'p95Ms', 'jitterMs']) assert.equal(q[stage][key], null)
	}
	assert.equal(q.download.deltaCount, 0)
	assert.equal(q.download.latencyIncreaseMs, null)
	assert.equal(q.upload.deltaCount, 0)
	assert.equal(q.upload.latencyIncreaseMs, null)
})

test('missing phase data leaves independent valid loaded summaries but no idle-dependent delta', () => {
	const row = entry()
	delete row.quality.idle
	delete row.quality.upload
	const q = computeTrends([row]).quality
	assert.equal(q.idle.count, 0)
	assert.equal(q.download.count, 1)
	assert.equal(q.download.deltaCount, 0)
	assert.equal(q.upload.count, 0)
})

test('delta validation requires ok status, finite number, valid same-run phases and tolerance', () => {
	const values = [NaN, Infinity, '10', 10.021, -10, null]
	for (const value of values) {
		const row = entry()
		row.quality.download.latencyIncreaseMs = value
		const q = computeTrends([row]).quality
		assert.equal(q.download.count, 1)
		assert.equal(q.download.deltaCount, 0)
	}
	for (const status of ['idle-after-load', 'no-idle', 'incomparable', 'insufficient-loaded', 'insufficient-idle', undefined]) {
		const row = entry()
		row.quality.download.deltaStatus = status
		assert.equal(computeTrends([row]).quality.download.deltaCount, 0)
	}
	for (const value of [9.98, 10.02]) {
		const row = entry()
		row.quality.download.latencyIncreaseMs = value
		assert.equal(computeTrends([row]).quality.download.latencyIncreaseMs, value)
	}
})

test('quality aggregation keeps finite extreme summary means and signed deltas', () => {
	const maximum = Number.MAX_VALUE
	const rows = [entry(0, maximum, maximum), entry(maximum, 0, 0), entry(0, maximum, maximum)]
	const q = computeTrends(rows).quality
	assert.ok(Number.isFinite(q.download.avgMs))
	assert.ok(Number.isFinite(q.download.latencyIncreaseMs))
	assert.equal(q.download.deltaCount, 3)
	assert.deepEqual(JSON.parse(JSON.stringify(q)), q)
})

test('watch selects compatible quality cohort before slicing last five', () => {
	const compatible = Array.from({ length: 8 }, (_, index) => entry(10 + index, 20 + index))
	const rows = compatible.flatMap(row => [legacy(), row, custom(), adaptive()])
	rows.push(compatible.at(-1))
	const result = watchHistorySummary(rows)
	const expected = [...compatible, compatible.at(-1)].slice(-5)
	assert.deepEqual(result.recent, expected)
	assert.equal(result.excluded, rows.length - 9)
	assert.equal(result.trends.count, 5)
	assert.equal(result.trends.quality.idle.count, 5)
	assert.equal(result.trends.quality.idle.avgMs, (14 + 15 + 16 + 17 + 17) / 5)
})

test('incomplete version-2 measurements do not enter complete cohorts or crash trends', () => {
	const good = entry(), bad = entry()
	delete bad.upload
	assert.deepEqual(selectHistoryCohort([good, bad]), [bad])
	assert.equal(computeTrends([good, bad]), null)
	assert.deepEqual(selectHistoryCohort([bad, good]), [good])
	assert.equal(computeTrends([null, false, []]), null)
})

test('history file reads legacy arrays without migration and rejects non-array JSON', () => {
	const dir = mkdtempSync(join(tmpdir(), 'netblip-quality-history-'))
	const path = join(dir, 'history.json')
	try {
		const rows = [legacy(), adaptive(), entry()]
		const raw = JSON.stringify(rows)
		writeFileSync(path, raw)
		assert.deepEqual(loadHistory(path), rows)
		computeTrends(loadHistory(path))
		assert.equal(readFileSync(path, 'utf8'), raw)
		for (const value of [null, {}, 1, 'bad']) {
			writeFileSync(path, JSON.stringify(value))
			assert.deepEqual(loadHistory(path), [])
		}
	} finally { rmSync(dir, { recursive: true, force: true }) }
})

test('quality history formatter displays valid counts, signed deltas and unavailable metrics without grades', () => {
	const first = entry(), latest = entry()
	latest.quality.download.status = 'insufficient'
	first.quality.upload.status = latest.quality.upload.status = 'unsupported'
	const q = computeTrends([first, latest]).quality
	const text = formatQualityTrends(q, 2)
	assert.match(text, /Idle: 2\/2 valid runs/)
	assert.match(text, /Download-loaded: 1\/2 valid runs/)
	assert.match(text, /Latency increase: \+10 ms \(1\/2 valid runs\)/)
	assert.match(text, /Upload-loaded: 0\/2 valid runs/)
	assert.match(text, /Latency increase: unavailable \(0\/2 valid runs\)/)
	assert.match(text, /not pooled probe percentiles/)
	assert.doesNotMatch(text, /undefined|null|grade|packet loss/i)
})

test('history CLI prints validated quality counts and excludes incompatible runs without leaking metadata', { timeout: 15000 }, async () => {
	const dir = mkdtempSync(join(tmpdir(), 'netblip-quality-history-cli-'))
	const historyFile = join(dir, 'history.json')
	const configFile = join(dir, 'config.json')
	const cli = fileURLToPath(new URL('../bin/cli.js', import.meta.url))
	const exec = promisify(execFile)
	const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(NETBLIP_|NODE_OPTIONS$)/i.test(key)))
	Object.assign(env, { NETBLIP_CONFIG: configFile, HOME: dir, USERPROFILE: dir })
	try {
		writeFileSync(configFile, JSON.stringify({ historyFile }))
		const first = entry(), latest = entry()
		latest.quality.download.status = 'insufficient'
		const bad = entry()
		bad.methodology.connectionQuality.probeEndpoint = 'https://private.invalid/?token=secret'
		writeFileSync(historyFile, JSON.stringify([legacy(), first, bad, latest]))
		const { stdout } = await exec(process.execPath, [cli, '--history'], { env, timeout: 5000 })
		assert.match(stdout, /Cohort: adaptive \+ quality \| Excluded: 2/)
		assert.match(stdout, /history & trends \(2 runs\)/)
		assert.match(stdout, /Download-loaded: 1\/2 valid runs/)
		assert.doesNotMatch(stdout, /private\.invalid|token=secret/)
		writeFileSync(historyFile, JSON.stringify([first, bad]))
		const unknown = await exec(process.execPath, [cli, '--trends'], { env, timeout: 5000 })
		assert.match(unknown.stdout, /quality history unavailable/)
		assert.doesNotMatch(unknown.stdout, /private\.invalid|token=secret/)
		delete bad.upload
		writeFileSync(historyFile, JSON.stringify([bad]))
		const incomplete = await exec(process.execPath, [cli, '--history'], { env, timeout: 5000 })
		assert.match(incomplete.stdout, /No complete comparable history measurements/)
	} finally { rmSync(dir, { recursive: true, force: true }) }
})

test('quality-bearing history keeps accompanying throughput and latency trends finite', () => {
	const maximum = Number.MAX_VALUE
	const rows = [entry(maximum, maximum, maximum), entry(maximum, maximum, maximum)]
	for (const row of rows) row.download = row.upload = maximum
	const trends = computeTrends(rows)
	for (const stage of ['download', 'upload', 'latency']) {
		assert.equal(trends[stage].avg, maximum)
		assert.equal(trends[stage].min, maximum)
		assert.equal(trends[stage].max, maximum)
		assert.equal(trends[stage].trend, 'stable')
	}
	assert.equal(trends.quality.idle.avgMs, maximum)
	assert.deepEqual(JSON.parse(JSON.stringify(trends)), trends)
	// Unknown quality methodology still isolates a single complete row.
	rows[1].methodology.version = 3
	const unknown = computeTrends(rows)
	assert.equal(unknown.download.avg, maximum)
	assert.equal(unknown.quality, undefined)
})

test('quality singleton aggregate counts the latest row only even with repeated references', () => {
	for (const factory of [custom, fast]) {
		const row = factory()
		const q = aggregateQualityHistory([row, row])
		assert.equal(q.idle.count, 1)
		assert.equal(q.download.deltaCount, 1)
	}
})

test('quality history rounded signed delta does not display a positive sign on zero', () => {
	const first = entry(10, 10, 10)
	const latest = entry(10, 10.01, 9.99)
	// Three runs with signed deltas of +0.01, 0 and 0 (and vice versa).
	latest.quality.download.latencyIncreaseMs = 0.01
	latest.quality.upload.latencyIncreaseMs = -0.01
	const result = computeTrends([first, entry(10, 10, 10), latest])
	assert.equal(result.quality.download.deltaCount, 3)
	assert.ok(result.quality.download.latencyIncreaseMs > 0)
	assert.ok(result.quality.upload.latencyIncreaseMs < 0)
	const output = formatQualityTrends(result.quality, result.count)
	assert.equal((output.match(/Latency increase: 0 ms/g) ?? []).length, 2)
	assert.doesNotMatch(output, /Latency increase: [+-]0 ms/)
})

test('watch history summary returns an empty window for malformed containers', () => {
	for (const value of [null, undefined, {}, 'bad', 42]) {
		assert.deepEqual(watchHistorySummary(value), { recent: [], excluded: 0, trends: null })
	}
})
