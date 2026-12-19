import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveConfig } from '../src/config.js'
import { speedtest, computeTrends } from '../src/index.js'
import { selectHistoryCohort } from '../src/history.js'
import { createServer } from 'node:http'
import { once } from 'node:events'

test('adaptive configuration defaults to fixed and merges partial settings', () => {
	const config = resolveConfig({ adaptive: { durationMs: 300 } })
	assert.equal(config.measurementMode, 'fixed')
	assert.equal(config.adaptive.durationMs, 300)
	assert.equal(config.adaptive.maxUploadBytes, 20971520)
})

test('adaptive configuration rejects unknown keys and invalid limits', () => {
	for (const adaptive of [null, [], { typo: 1 }, { durationMs: 249 }, { warmupDurationMs: -1 }, { maxUploadBytes: 0 }]) {
		assert.throws(() => resolveConfig({ adaptive }))
	}
	assert.throws(() => resolveConfig({ measurementMode: 'unknown' }))
	assert.throws(() => resolveConfig({ measurementMode: 'adaptive', adaptive: { durationMs: 250, warmupDurationMs: 100 }, downloadTimeoutMs: 350 }))
})

test('public adaptive download preserves explicit URL and result shape', async () => {
	let requested
	const server = createServer((req, res) => { requested = req.url; res.end(Buffer.alloc(1024)) })
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	try {
		const result = await speedtest({ measurementMode: 'adaptive', stages: ['download'],
			downloadUrl: 'http://127.0.0.1:' + server.address().port + '/signed?token=fixture',
			adaptive: { maxDownloadBytes: 1024, durationMs: 1000 },
		})
		assert.deepEqual(Object.keys(result).sort(), ['download', 'provider', 'unit'])
		assert.ok(result.download >= 0)
		assert.equal(requested, '/signed?token=fixture')
	} finally {
		server.closeAllConnections?.()
		await new Promise(resolve => server.close(resolve))
	}
})

const methodology = { mode: 'adaptive', version: 1, provider: 'cloudflare', durationMs: 5000,
	warmupDurationMs: 0, maxDownloadBytes: 52428800, maxUploadBytes: 20971520,
	maxUploadProbeBytes: 8388608, latencySamples: 5,
	endpoints: { latency: 'cloudflare', download: 'cloudflare', upload: 'cloudflare' } }
function entry(download, metadata) {
	return { download, upload: 10, latency: { avg: 20 }, timestamp: '2026-01-01', ...(metadata ? { methodology: metadata } : {}) }
}

test('trends select latest adaptive methodology cohort', () => {
	const entries = [entry(100), entry(10, methodology), entry(99, { ...methodology, durationMs: 300 }), entry(20, methodology)]
	assert.equal(computeTrends(entries).count, 2)
	assert.equal(computeTrends(entries).download.avg, 15)
	assert.equal(computeTrends([...entries, entry(50)]).download.avg, 75)
})

test('custom adaptive endpoints never aggregate across runs', () => {
	const custom = { ...methodology, endpoints: { ...methodology.endpoints, download: 'custom' } }
	const entries = [entry(10, custom), entry(20, custom)]
	assert.deepEqual(selectHistoryCohort(entries), [entries[1]])
	assert.equal(computeTrends(entries).count, 1)
})
