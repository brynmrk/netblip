import assert from 'node:assert/strict'
import netblip, { speedtest, loadHistory, computeTrends } from 'netblip'
import type { AbortSignalLike, SpeedtestOptions, SpeedtestResult } from 'netblip'

const base = process.argv[2]
assert.ok(base)
const controller = new AbortController()
const signal: AbortSignalLike = controller.signal
const options: SpeedtestOptions = {
	provider: 'cloudflare',
	latencyUrl: base + '/latency',
	downloadUrl: base + '/download',
	uploadUrl: base + '/upload',
	latencySamples: 3,
	stages: ['latency'],
	signal,
}
assert.equal(netblip.speedtest, speedtest)
assert.equal(netblip.loadHistory, loadHistory)
assert.equal(netblip.computeTrends, computeTrends)
const result: SpeedtestResult = await speedtest(options)
assert.equal(result.unit, 'Mbps')
assert.equal(result.provider, 'cloudflare')
assert.ok(result.latency)
assert.ok(Number.isFinite(result.latency.avg) && result.latency.avg >= 0)
assert.equal(result.download, undefined)
assert.equal(result.upload, undefined)
assert.equal(result.quality, undefined)
assert.deepEqual(loadHistory(process.argv[3]), [])
assert.equal(computeTrends([]), null)
controller.abort()
await assert.rejects(speedtest(options), { code: 'NETBLIP_ABORTED' })
console.log('Emitted ESM loopback passed on ' + process.version)
