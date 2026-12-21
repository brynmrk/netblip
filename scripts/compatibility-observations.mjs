import assert from 'node:assert/strict'
import { mkdir, realpath, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { homedir } from 'node:os'

const root = process.cwd()
const base = process.env.COMPAT_BASE
const result = {}
const requests = globalThis.compatibilityRequests
const ns = await import('netblip')
const { speedtest, loadHistory, computeTrends } = ns
const installed = join(root, 'node_modules', 'netblip')
// Internal test seam: inspect effective options from each installed artifact,
// not an additional supported import path. Public effects are checked below.
const { resolveConfig } = await import(pathToFileURL(join(installed, 'src', 'config.js')))
const defaults = {
	provider: 'cloudflare', measurementMode: 'fixed', latencyUrl: null, downloadUrl: null, uploadUrl: null,
	latencySamples: 5, uploadSizeMB: 10, stages: ['latency', 'download', 'upload'],
	providerTimeoutMs: 15000, latencyTimeoutMs: 15000, downloadTimeoutMs: 60000, uploadTimeoutMs: 60000,
	saveHistory: false, historyFile: null,
	adaptive: { durationMs: 5000, warmupDurationMs: 0, maxDownloadBytes: 52428800, maxUploadBytes: 20971520, maxUploadProbeBytes: 8388608 },
	connectionQuality: { enabled: false, sampleIntervalMs: 250, probeTimeoutMs: 1000, maxProbesPerStage: 32 },
}

function observe(name, value) {
	assert.ok(!Object.hasOwn(result, name), name)
	result[name] = value
}

const config = join(root, 'explicit.json')
const local = join(root, 'netblip.config.json')
const home = join(homedir(), '.netbliprc')
const cache = join(homedir(), '.netblip', 'fast-token-cache.json')
assert.equal(await realpath(homedir()), await realpath(root), 'Isolated home required')
function resetEnv(overrides = {}) {
	for (const key of Object.keys(process.env)) if (/^NETBLIP_/i.test(key)) delete process.env[key]
	Object.assign(process.env, overrides)
}
async function setConfig(value = {}) {
	resetEnv({ NETBLIP_CONFIG: config })
	await writeFile(config, JSON.stringify(value))
}

observe('exports', { names: Object.keys(ns).sort(), defaultNames: Object.keys(ns.default).sort(),
	identities: ['speedtest', 'loadHistory', 'computeTrends'].map(name => typeof ns[name] === 'function' && ns[name] === ns.default[name]) })
for (const subpath of ['src/index.js', 'src/config.js', 'src/history.js', 'src/index.d.ts', 'src/measurement-types.d.ts', 'measurement-types.js', 'package.json', 'bin/cli.js', 'netblip.config.example.json']) {
	await assert.rejects(import('netblip/' + subpath), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
}
observe('deep-imports', 9)
if (process.argv.includes('--exports-only')) {
	console.log(JSON.stringify(result))
	process.exit(0)
}

resetEnv()
observe('defaults', resolveConfig())
if (process.argv.includes('--defaults-only')) {
	console.log(JSON.stringify(result))
	process.exit(0)
}
assert.deepEqual(resolveConfig(), defaults)
await writeFile(home, JSON.stringify({ latencySamples: 2 }))
observe('home-config', resolveConfig().latencySamples)
await writeFile(local, JSON.stringify({ latencySamples: 3 }))
observe('project-config', resolveConfig().latencySamples)
await setConfig({ latencySamples: 4 })
observe('explicit-config', resolveConfig().latencySamples)
resetEnv({ NETBLIP_CONFIG: join(root, 'missing.json') })
observe('missing-explicit-no-fallback', resolveConfig().latencySamples)
await writeFile(config, '{')
resetEnv({ NETBLIP_CONFIG: config })
observe('malformed-explicit-no-fallback', resolveConfig().latencySamples)
await rm(local)
await rm(home)
const fileOptions = {
	provider: 'fast', measurementMode: 'adaptive', latencyUrl: 'https://file.invalid/l', downloadUrl: 'https://file.invalid/d',
	uploadUrl: 'https://file.invalid/u', latencySamples: 4, uploadSizeMB: 2, stages: ['download', 'upload', 'latency'],
	providerTimeoutMs: 20000, latencyTimeoutMs: 21000, downloadTimeoutMs: 22000, uploadTimeoutMs: 23000,
	saveHistory: false, historyFile: 'file.json',
	adaptive: { durationMs: 4000, warmupDurationMs: 100, maxDownloadBytes: 2000, maxUploadBytes: 3000, maxUploadProbeBytes: 2000 },
	connectionQuality: { enabled: true, sampleIntervalMs: 200, probeTimeoutMs: 300, maxProbesPerStage: 4 },
}
await setConfig(fileOptions)
observe('file-options', resolveConfig())
const envOptions = {
	NETBLIP_PROVIDER: 'cloudflare', NETBLIP_MEASUREMENT_MODE: 'fixed',
	NETBLIP_LATENCY_URL: 'https://env.invalid/l', NETBLIP_DOWNLOAD_URL: 'https://env.invalid/d', NETBLIP_UPLOAD_URL: 'https://env.invalid/u',
	NETBLIP_LATENCY_SAMPLES: '6', NETBLIP_UPLOAD_SIZE_MB: '3', NETBLIP_PROVIDER_TIMEOUT_MS: '31000',
	NETBLIP_LATENCY_TIMEOUT_MS: '32000', NETBLIP_DOWNLOAD_TIMEOUT_MS: '33000', NETBLIP_UPLOAD_TIMEOUT_MS: '34000',
	NETBLIP_SAVE_HISTORY: '1', NETBLIP_HISTORY_FILE: 'env.json', NETBLIP_ADAPTIVE_DURATION_MS: '6000',
	NETBLIP_ADAPTIVE_WARMUP_DURATION_MS: '200', NETBLIP_ADAPTIVE_MAX_DOWNLOAD_BYTES: '4000',
	NETBLIP_ADAPTIVE_MAX_UPLOAD_BYTES: '5000', NETBLIP_ADAPTIVE_MAX_UPLOAD_PROBE_BYTES: '3000',
	NETBLIP_QUALITY_ENABLED: '0', NETBLIP_QUALITY_INTERVAL_MS: '400',
	NETBLIP_QUALITY_PROBE_TIMEOUT_MS: '500', NETBLIP_QUALITY_MAX_PROBES: '6',
}
Object.assign(process.env, envOptions)
observe('env-options', resolveConfig())
const runtimeOptions = {
	...fileOptions, provider: 'cloudflare', stages: ['upload', 'latency', 'download'], saveHistory: true,
	adaptive: { durationMs: 7000 }, connectionQuality: { enabled: true, maxProbesPerStage: 8 },
}
observe('runtime-precedence', resolveConfig(runtimeOptions))
observe('nested-layer-precedence', resolveConfig({ adaptive: { durationMs: 8000 }, connectionQuality: { maxProbesPerStage: 9 } }))
await setConfig()
Object.assign(process.env, { NETBLIP_SAVE_HISTORY: '1', NETBLIP_MEASUREMENT_MODE: 'adaptive' })
observe('runtime-disable-env-save-and-mode', resolveConfig({ saveHistory: false, measurementMode: 'fixed' }))
await setConfig()
const validation = [
	['provider', { provider: 'other' }, 'TypeError'], ['mode', { measurementMode: 'FIXED' }, 'TypeError'],
	...['latencyUrl', 'downloadUrl', 'uploadUrl'].map(key => [key, { [key]: 'file:///x' }, 'TypeError']),
	['stages-empty', { stages: [] }, 'TypeError'], ['stages-duplicate', { stages: ['latency', 'latency'] }, 'TypeError'],
	['stages-unknown', { stages: ['other'] }, 'TypeError'], ['saveHistory', { saveHistory: 'yes' }, 'TypeError'],
	['historyFile', { historyFile: ' ' }, 'TypeError'], ['onProgress', { onProgress: true }, 'TypeError'],
	['partial-save', { stages: ['latency'], saveHistory: true }, 'Error'],
	['adaptive-shape', { adaptive: [] }, 'TypeError'], ['adaptive-key', { adaptive: { other: 1 } }, 'TypeError'],
	['quality-shape', { connectionQuality: [] }, 'TypeError'], ['quality-key', { connectionQuality: { other: 1 } }, 'TypeError'],
	['quality-enabled', { connectionQuality: { enabled: 1 } }, 'TypeError'],
	['quality-fixed', { connectionQuality: { enabled: true } }, 'TypeError'],
	['adaptive-credential', { measurementMode: 'adaptive', latencyUrl: 'https://u:p@example.invalid/' }, 'TypeError'],
	['duration-timeout', { measurementMode: 'adaptive', adaptive: { durationMs: 5000 }, downloadTimeoutMs: 5000 }, 'RangeError'],
]
const numeric = [
	['latencySamples', 1, 100, true], ['uploadSizeMB', 1 / 1048576, 100, false],
	...['providerTimeoutMs', 'latencyTimeoutMs', 'downloadTimeoutMs', 'uploadTimeoutMs'].map(key => [key, 1, 300000, true]),
	['adaptive.durationMs', 250, 30000, true], ['adaptive.warmupDurationMs', 0, 30000, true],
	['adaptive.maxDownloadBytes', 1, 104857600, true], ['adaptive.maxUploadBytes', 1, 104857600, true],
	['adaptive.maxUploadProbeBytes', 1, 8388608, true],
	['connectionQuality.sampleIntervalMs', 100, 5000, true], ['connectionQuality.probeTimeoutMs', 100, 5000, true],
	['connectionQuality.maxProbesPerStage', 1, 64, true],
]
function option(path, value) {
	const [first, second] = path.split('.')
	return second ? { [first]: { [second]: value } } : { [first]: value }
}
for (const [key, min, max, integer] of numeric) {
	for (const [label, value] of [['min', min], ['max', max]]) {
		const resolved = resolveConfig(option(key, value))
		observe('boundary-' + key + '-' + label, key.split('.').reduce((obj, field) => obj[field], resolved))
	}
	for (const [label, value] of [['type', '5'], ['nan', NaN], ['infinite', Infinity], ['low', min - 1], ['high', max + 1], ...(integer ? [['fraction', min + 0.5]] : [])]) {
		validation.push([key + '-' + label, option(key, value), 'RangeError'])
	}
}
for (const [name, input, expected] of validation) {
	const before = requests.length
	let error
	try { await speedtest(input) } catch (err) { error = err }
	assert.ok(error, name + ': expected rejection')
	assert.equal(error.name, expected, name)
	assert.equal(requests.length, before, name + ': validation dispatched transport')
	observe('invalid-' + name, error.name)
}
for (const [name, overrides] of [
	['quality-env-strict', { NETBLIP_QUALITY_INTERVAL_MS: '1e3' }],
	['quality-env-enabled', { NETBLIP_QUALITY_ENABLED: 'yes' }],
	['adaptive-env-blank', { NETBLIP_ADAPTIVE_DURATION_MS: ' ' }],
	['quality-invalid-overridden', { NETBLIP_QUALITY_MAX_PROBES: '0' }],
]) {
	Object.assign(process.env, overrides)
	let error
	try { resolveConfig({ connectionQuality: { enabled: false, maxProbesPerStage: 3 } }) } catch (err) { error = err }
	assert.ok(error, name)
	observe(name, error.name)
	await setConfig()
}

const options = {
	provider: 'cloudflare', latencyUrl: base + '/latency', downloadUrl: base + '/download',
	uploadUrl: base + '/upload', latencySamples: 3, uploadSizeMB: 1 / 1024,
}
const adaptive = { measurementMode: 'adaptive', adaptive: { durationMs: 3000, maxDownloadBytes: 1024, maxUploadBytes: 1024, maxUploadProbeBytes: 1024 } }
const quality = { ...adaptive, connectionQuality: { enabled: true, maxProbesPerStage: 2 } }
function metric(value) {
	assert.ok(Number.isFinite(value) && value >= 0)
	return 'number'
}
function normalize(value) {
	// Compare stable values/keys, not scheduler- or network-dependent numbers.
	// All actual metric values must still be finite and nonnegative.
	const output = {}
	for (const [key, item] of Object.entries(value)) {
		if (key === 'download' || key === 'upload') output[key] = metric(item)
		else if (key === 'latency') output[key] = Object.fromEntries(Object.entries(item).map(([k, v]) => [k, metric(v)]))
		else if (key === '_uploadNote') { assert.equal(typeof item, 'string'); output[key] = 'diagnostic-string' }
		else if (key === 'timestamp') { assert.equal(new Date(item).toISOString(), item); output[key] = 'ISO-timestamp' }
		else if (key === 'quality') {
			const phases = {}
			for (const [name, phase] of Object.entries(item)) {
				if (!['idle', 'download', 'upload'].includes(name)) { phases[name] = phase; continue }
				for (const count of ['attempted', 'successful', 'failed', 'discarded']) assert.ok(Number.isInteger(phase[count]) && phase[count] >= 0)
				assert.equal(phase.attempted, phase.successful + phase.failed + phase.discarded)
				assert.ok(['ok', 'insufficient', 'failed', 'unsupported'].includes(phase.status))
				for (const key of ['avgMs', 'minMs', 'maxMs', 'p50Ms', 'p95Ms', 'jitterMs']) {
					if (phase.status === 'ok') metric(phase[key])
					else assert.equal(phase[key], null)
				}
				assert.equal(phase.status === 'ok', phase.successful >= 3)
				if (name === 'idle') assert.equal(phase.status, 'ok')
				else {
					assert.ok(phase.attempted <= 2)
					assert.equal(phase.latencyIncreaseMs, null)
					// With cap two and successful idle probes the reason is deterministic.
					assert.ok(['no-idle', 'idle-after-load', 'insufficient-loaded'].includes(phase.deltaStatus))
				}
				phases[name] = { keys: Object.keys(phase).sort(), ...(name === 'idle' ? { status: phase.status, attempted: phase.attempted, successful: phase.successful } : { loadEndpoint: phase.loadEndpoint, pathRelation: phase.pathRelation, deltaStatus: phase.deltaStatus, latencyIncreaseMs: phase.latencyIncreaseMs }) }
			}
			output[key] = phases
		} else output[key] = item
	}
	return output
}
async function measure(name, input) {
	const progress = []
	const start = requests.length
	const actual = await speedtest({ ...input, onProgress: event => progress.push(event) })
	const observation = { result: normalize(actual), progress }
	// Stable request observations for fixed mode; no timing-derived adaptive
	// dispatch counts. The public option precedence affects actual transport.
	if (!input.measurementMode || input.measurementMode === 'fixed') observation.requests = requests.slice(start)
	observe(name, observation)
	return actual
}
await measure('fixed-default', { ...options, latencySamples: 5 })
if (process.argv.includes('--shape-only')) {
	console.log(JSON.stringify(result))
	process.exit(0)
}
await measure('fixed-partial-order', { ...options, stages: ['upload', 'latency'] })
await setConfig({ ...options, latencySamples: 2, uploadSizeMB: 2 / 1024 })
Object.assign(process.env, { NETBLIP_LATENCY_SAMPLES: '4', NETBLIP_UPLOAD_SIZE_MB: String(3 / 1024) })
await measure('public-layer-precedence', { latencySamples: 1, uploadSizeMB: 1 / 1024, stages: ['latency', 'upload'] })
assert.equal(result['public-layer-precedence'].requests.filter(r => r.method === 'HEAD').length, 1)
assert.equal(result['public-layer-precedence'].requests.find(r => r.method === 'POST').bytes, 1024)
await setConfig()
await measure('adaptive-full', { ...options, ...adaptive })
await measure('quality-idle-only', { ...options, ...quality, stages: ['latency'] })
await measure('quality-load-only', { ...options, ...quality, stages: ['download'] })
await measure('quality-load-before-idle', { ...options, ...quality, stages: ['download', 'latency'] })
assert.equal(result['quality-load-only'].result.quality.download.deltaStatus, 'no-idle')
assert.equal(result['quality-load-before-idle'].result.quality.download.deltaStatus, 'idle-after-load')
for (const [name, mode] of [['fixed', {}], ['v1', adaptive], ['v2', quality]]) {
	const historyFile = join(root, name + '.json')
	await measure('save-' + name, { ...options, ...mode, saveHistory: true, historyFile })
	const rows = loadHistory(historyFile)
	assert.equal(rows.length, 1)
	observe('saved-' + name, normalize(rows[0]))
}
await rm(cache, { force: true })
globalThis.compatibilityFastMode = 'success'
await measure('fast-success-upload-override', { ...options, provider: 'fast', stages: ['upload'] })
await measure('fast-success-latency-only', { ...options, provider: 'fast', latencyUrl: null, stages: ['latency'] })
await rm(cache, { force: true })
globalThis.compatibilityFastMode = 'fallback'
await measure('fast-fallback-upload', { ...options, provider: 'fast', stages: ['upload'] })
await measure('fast-fallback-partial', { ...options, provider: 'fast', stages: ['latency'] })
for (const name of ['fast-success-upload-override', 'fast-success-latency-only', 'fast-fallback-upload', 'fast-fallback-partial']) {
	const value = result[name].result
	assert.equal(value.provider, name.includes('fallback') ? 'cloudflare' : 'fast')
	assert.equal(Object.hasOwn(value, '_uploadNote'), name.includes('upload'))
}
assert.equal(result['fast-success-upload-override'].requests.at(-1).url, options.uploadUrl)
await rm(cache, { force: true })
async function reject(name, input, expected) {
	let error
	try { await speedtest(input) } catch (err) { error = err }
	assert.ok(error, name)
	const actual = { code: error.code, stage: error.stage, ...(error.timeoutMs !== undefined ? { timeoutMs: error.timeoutMs } : {}), ...(error.cause !== undefined ? { cause: error.cause } : {}) }
	assert.deepEqual(actual, expected, name)
	observe(name, actual)
}
globalThis.compatibilityFastMode = 'stall'
await reject('provider-timeout', { ...options, provider: 'fast', providerTimeoutMs: 50 }, { code: 'NETBLIP_TIMEOUT', stage: 'provider', timeoutMs: 50 })
globalThis.compatibilityFastMode = 'success'
for (const stage of ['latency', 'download', 'upload']) {
	await reject(stage + '-timeout', { ...options, stages: [stage], [stage + 'Url']: base + '/stall', [stage + 'TimeoutMs']: 50 }, { code: 'NETBLIP_TIMEOUT', stage, timeoutMs: 50 })
}
await reject('download-no-sample', { ...options, ...adaptive, stages: ['download'], downloadUrl: base + '/stall', adaptive: { ...adaptive.adaptive, durationMs: 250 } }, { code: 'NETBLIP_NO_SAMPLE', stage: 'download' })
await reject('upload-no-sample', { ...options, ...adaptive, stages: ['upload'], uploadUrl: base + '/stall-upload', adaptive: { ...adaptive.adaptive, durationMs: 250 } }, { code: 'NETBLIP_NO_SAMPLE', stage: 'upload' })
const abort = new AbortController()
abort.abort('fixture-abort')
await reject('preabort', { ...options, signal: abort.signal }, { code: 'NETBLIP_ABORTED', stage: 'provider', cause: 'fixture-abort' })
const structural = { aborted: true, reason: 'structural-abort', addEventListener() {}, removeEventListener() {} }
await reject('structural-preabort', { ...options, signal: structural }, { code: 'NETBLIP_ABORTED', stage: 'provider', cause: 'structural-abort' })
for (const stage of ['latency', 'download', 'upload']) {
	const active = new AbortController()
	await reject(stage + '-abort', { ...options, signal: active.signal, stages: [stage], onProgress: () => active.abort('stage-abort') }, { code: 'NETBLIP_ABORTED', stage, cause: 'stage-abort' })
}
let callbackError
try { await speedtest({ ...options, onProgress() { throw new Error('fixture-callback') } }) } catch (err) { callbackError = err }
assert.equal(callbackError?.message, 'fixture-callback')
observe('callback-rejection', callbackError.message)

function fixed(value, timestamp = '2026-12-01T00:00:00.000Z') {
	return { provider: 'cloudflare', unit: 'Mbps', download: value, upload: value, latency: { avg: value, min: value, max: value, jitter: 0 }, timestamp }
}
function methodology() {
	return { mode: 'adaptive', version: 1, provider: 'cloudflare', ...defaults.adaptive, latencySamples: 5,
		endpoints: { latency: 'cloudflare', download: 'cloudflare', upload: 'cloudflare' } }
}
function v1(value) { return { ...fixed(value), methodology: methodology() } }
function phase(value) {
	return { status: 'ok', attempted: 3, successful: 3, failed: 0, discarded: 0,
		avgMs: value, minMs: value, maxMs: value, p50Ms: value, p95Ms: value, jitterMs: 0 }
}
function v2(value) {
	const loaded = { ...phase(value + 2), loadEndpoint: 'cloudflare', pathRelation: 'same-provider', deltaStatus: 'ok', latencyIncreaseMs: 2 }
	return { ...fixed(value), methodology: { ...methodology(), version: 2, connectionQuality: { version: 1, ...defaults.connectionQuality, enabled: true, minimumSuccessfulSamples: 3, probeMethod: 'head', probeEndpoint: 'cloudflare', pathRelations: { download: 'same-provider', upload: 'same-provider' } } },
		quality: { version: 1, unit: 'ms', probeEndpoint: 'cloudflare', probeMethod: 'head', idle: phase(value), download: { ...loaded }, upload: { ...loaded } } }
}
for (const [name, entries] of [
	['empty', []], ['fixed-zero-positive', [fixed(0), fixed(10)]], ['fixed-zero-zero', [fixed(0), fixed(0)]],
	['fixed-negative-trend', [fixed(10), fixed(0)]], ['fixed-threshold', [fixed(100), fixed(105)]],
	['fixed-order', [fixed(10, '2026-12-02T00:00:00.000Z'), fixed(20)]],
	['legacy-fixed', [fixed(10), { ...fixed(20), methodology: { mode: 'fixed' } }]],
	['mixed-v1', [fixed(10), v1(20), v2(30), v1(40)]],
	['mixed-v2', [v2(10), v1(20), fixed(30), v2(40)]],
	['mixed-fixed', [v1(10), v2(20), fixed(30)]],
	['v1-custom', [v1(10), { ...v1(20), methodology: { ...methodology(), endpoints: { ...methodology().endpoints, latency: 'custom' } } }]],
	['v2-unknown', [v2(10), { ...v2(20), methodology: { ...v2(20).methodology, version: 3 } }]],
]) observe('trends-' + name, computeTrends(entries))
// Verify that each effective methodology setting changes the cohort key.
for (const [key, value] of Object.entries({ durationMs: 6000, warmupDurationMs: 100, maxDownloadBytes: 10000, maxUploadBytes: 10000000, maxUploadProbeBytes: 1000, latencySamples: 6 })) {
	for (const [version, factory] of [['v1', v1], ['v2', v2]]) {
		const first = factory(10), latest = factory(20)
		first.methodology[key] = value
		const trends = computeTrends([first, latest])
		assert.equal(trends.count, 1)
		observe('cohort-' + version + '-' + key, trends)
	}
}
for (const [key, value] of Object.entries({ sampleIntervalMs: 100, probeTimeoutMs: 500, maxProbesPerStage: 16 })) {
	const first = v2(10), latest = v2(20)
	first.methodology.connectionQuality[key] = value
	const trends = computeTrends([first, latest])
	assert.equal(trends.count, 1)
	observe('cohort-v2-' + key, trends)
}
for (const provider of ['fast', 'custom']) {
	function external(value) {
		const row = v2(value)
		const { methodology: m, quality: q } = row
		if (provider === 'fast') {
			row.provider = m.provider = 'fast'
			m.endpoints.latency = m.endpoints.download = 'fast'
			q.probeMethod = m.connectionQuality.probeMethod = 'range'
			q.download.loadEndpoint = 'fast'
			q.upload.pathRelation = m.connectionQuality.pathRelations.upload = 'different-provider'
		} else {
			m.endpoints.latency = 'custom'
			for (const stage of ['download', 'upload']) q[stage].pathRelation = m.connectionQuality.pathRelations[stage] = 'custom-or-unknown'
		}
		q.probeEndpoint = m.connectionQuality.probeEndpoint = provider
		return row
	}
	const trends = computeTrends([external(10), external(20)])
	assert.equal(trends.count, 1)
	assert.ok(trends.quality)
	observe('cohort-v2-' + provider, trends)
}
for (const [name, contents] of [['raw', JSON.stringify([null, 1, { unknown: true }])], ['malformed', '{'], ['non-array', '{}']]) {
	const path = join(root, 'read-' + name + '.json')
	await writeFile(path, contents)
	observe('load-' + name, loadHistory(path))
}
observe('load-missing', loadHistory(join(root, 'absent.json')))
await mkdir(join(root, '.netblip'), { recursive: true })
await writeFile(join(root, '.netblip', 'history.json'), '[1]')
observe('load-default', loadHistory())
process.env.NETBLIP_HISTORY_FILE = join(root, 'env-history.json')
await writeFile(process.env.NETBLIP_HISTORY_FILE, '[2]')
observe('load-env', loadHistory())
observe('load-explicit', loadHistory(join(root, '.netblip', 'history.json')))
assert.deepEqual(globalThis.compatibilityUnexpected, [])
console.log(JSON.stringify(result))
