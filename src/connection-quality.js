// Internal connection quality aggregation. The public API integration belongs
// to #84; this module never performs I/O or modifies legacy latency results.
const endpoints = ['cloudflare', 'fast', 'custom']
const methods = ['head', 'range']
const stageNames = ['latency', 'download', 'upload']
const metricNames = ['avgMs', 'minMs', 'maxMs', 'p50Ms', 'p95Ms', 'jitterMs']

function invalid() {
	throw new TypeError('Invalid internal quality observations')
}

function mean(values) {
	const lower = Math.min(...values)
	const upper = Math.max(...values)
	// Constant observations must have an exact mean and zero MAD.
	if (lower === upper) return upper === 0 ? 0 : upper
	const sum = values.reduce((total, value) => total + value, 0)
	// Keep the normal measurement calculation unchanged. If summation
	// overflows, normalize to [0, 1], average, then rescale. Summing
	// value / length is not sufficient: rounding can still overflow.
	const average = Number.isFinite(sum) ? sum / values.length :
		upper * (values.reduce((total, value) => total + value / upper, 0) / values.length)
	// Enforce the mathematical bounds despite floating-point roundoff.
	return Math.min(upper, Math.max(lower, average))
}

function roundMs(value) {
	// At this magnitude binary64 spacing exceeds a cent. Rounding to
	// hundredths cannot change the representable value; scaling can
	// introduce spurious rounding or overflow.
	if (Math.abs(value) >= 2 ** 46) return value
	const rounded = Math.round(value * 100) / 100
	return rounded === 0 ? 0 : rounded
}

// Adapt #80's idle collector to #81/#82's raw count/sample shape. No
// independent measurement or rounding, and no change to all-failed rejection
// in collectQualityIdle. Missing idle is represented by an omitted stage.
export function idleQualityObservations(collected) {
	if (!Array.isArray(collected?.outcomes) || !Array.isArray(collected.samples)) invalid()
	let successful = 0
	let failed = 0
	let discarded = 0
	for (const outcome of collected.outcomes) {
		if (outcome?.status === 'success') {
			if (outcome.elapsedMs !== collected.samples[successful]) invalid()
			successful++
		} else if (outcome?.status === 'failed' || outcome?.status === 'timeout') failed++
		else if (outcome?.status === 'cancelled') discarded++
		else invalid()
	}
	const raw = { attempted: collected.outcomes.length, successful, failed, discarded, samples: [...collected.samples] }
	validateObservations(raw, 100)
	return raw
}

function validateObservations(raw, limit) {
	if (!raw || !Array.isArray(raw.samples)) invalid()
	const { attempted, successful, failed, discarded, samples, unsupported = false } = raw
	if (![attempted, successful, failed, discarded].every(value =>
		Number.isSafeInteger(value) && value >= 0 && value <= limit) ||
		attempted !== successful + failed + discarded ||
		samples.length !== successful ||
		typeof unsupported !== 'boolean' ||
		(unsupported && successful !== 0)) invalid()
	// Array iteration also detects holes (unlike Array.every).
	for (const value of samples) if (!Number.isFinite(value) || value < 0) invalid()
}

function summarize(raw, limit) {
	validateObservations(raw, limit)
	const { attempted, successful, failed, discarded, samples, unsupported = false } = raw
	const status = unsupported ? 'unsupported' :
		attempted > 0 && failed === attempted ? 'failed' :
		successful < 3 ? 'insufficient' : 'ok'
	const summary = { status, attempted, successful, failed, discarded }
	if (status !== 'ok') {
		for (const name of metricNames) summary[name] = null
		return { summary, rawMean: null }
	}
	const sorted = [...samples].sort((left, right) => left - right)
	const rawMean = mean(sorted)
	const percentile = p => sorted[Math.ceil(p * sorted.length) - 1]
	Object.assign(summary, {
		avgMs: roundMs(rawMean),
		minMs: roundMs(sorted[0]),
		maxMs: roundMs(sorted[sorted.length - 1]),
		p50Ms: roundMs(percentile(0.5)),
		p95Ms: roundMs(percentile(0.95)),
		jitterMs: roundMs(mean(sorted.map(value => Math.abs(value - rawMean)))),
	})
	return { summary, rawMean }
}

// Metadata is derived from the resolved provider and explicit overrides by
// the caller. Never compare endpoint categories in place of probe identity.
export function qualityEndpointCategories(actualProvider, overrides = {}) {
	if (actualProvider !== 'cloudflare' && actualProvider !== 'fast') invalid()
	return {
		probeEndpoint: overrides.latencyUrl != null ? 'custom' : actualProvider,
		download: overrides.downloadUrl != null ? 'custom' : actualProvider,
		upload: overrides.uploadUrl != null ? 'custom' : 'cloudflare',
	}
}

function pathRelation(probeEndpoint, loadEndpoint) {
	if (probeEndpoint === 'custom' || loadEndpoint === 'custom') return 'custom-or-unknown'
	return probeEndpoint === loadEndpoint ? 'same-provider' : 'different-provider'
}

function knownIdentity(phase) {
	if (typeof phase?.probeUrl !== 'string' || !methods.includes(phase.probeMethod)) return false
	try {
		const url = new URL(phase.probeUrl)
		return url.protocol === 'https:' || url.protocol === 'http:'
	} catch {
		return false
	}
}

function comparable(idle, loaded, probeMethod) {
	return knownIdentity(idle) && knownIdentity(loaded) &&
		idle.probeUrl === loaded.probeUrl &&
		idle.probeMethod === loaded.probeMethod &&
		idle.probeMethod === probeMethod
}

// Each selected phase record contains { observations, probeUrl, probeMethod }
// and for load stages, loadEndpoint. All phases belong to this invocation.
// Raw identity is only used for comparison and is never copied to the result.
export function buildQualityResult({ stages, probeEndpoint, probeMethod, phases } = {}) {
	if (!Array.isArray(stages) || !stages.length ||
		[...stages].some(stage => !stageNames.includes(stage)) ||
		new Set(stages).size !== stages.length ||
		!endpoints.includes(probeEndpoint) || !methods.includes(probeMethod) ||
		!phases || typeof phases !== 'object') invalid()
	const result = { version: 1, unit: 'ms', probeEndpoint, probeMethod }
	const summarized = new Map()
	for (const stage of stages) {
		const phase = phases[stage]
		if (!phase || (stage !== 'latency' && !endpoints.includes(phase.loadEndpoint)) ||
			(stage === 'latency' && phase.observations?.unsupported === true)) invalid()
		summarized.set(stage, summarize(phase.observations, stage === 'latency' ? 100 : 64))
	}
	for (const stage of stages) {
		const { summary, rawMean } = summarized.get(stage)
		if (stage === 'latency') {
			result.idle = summary
			continue
		}
		const phase = phases[stage]
		const idle = summarized.get('latency')
		let deltaStatus = 'ok'
		let latencyIncreaseMs = null
		if (!idle) deltaStatus = 'no-idle'
		else if (stages.indexOf('latency') > stages.indexOf(stage)) deltaStatus = 'idle-after-load'
		else if (idle.summary.status !== 'ok') deltaStatus = 'insufficient-idle'
		else if (summary.status !== 'ok') deltaStatus = 'insufficient-loaded'
		else if (!comparable(phases.latency, phase, probeMethod)) deltaStatus = 'incomparable'
		else latencyIncreaseMs = roundMs(rawMean - idle.rawMean)
		result[stage] = {
			...summary, loadEndpoint: phase.loadEndpoint,
			pathRelation: pathRelation(probeEndpoint, phase.loadEndpoint),
			latencyIncreaseMs, deltaStatus,
		}
	}
	return result
}
