// Version-2 history validation and aggregation. Persisted data is untrusted;
// only known categories and finite validated numbers enter quality trends.
const categories = ['cloudflare', 'fast', 'custom']
const fields = ['avgMs', 'minMs', 'maxMs', 'p50Ms', 'p95Ms', 'jitterMs']
const stages = ['idle', 'download', 'upload']

function record(value) {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function integer(value, min, max) {
	return Number.isSafeInteger(value) && value >= min && value <= max
}
function nonnegative(value) {
	return Number.isFinite(value) && value >= 0
}
function exactKeys(value, keys) {
	return record(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
}
function relation(probe, load) {
	return probe === 'custom' || load === 'custom' ? 'custom-or-unknown' :
		probe === load ? 'same-provider' : 'different-provider'
}

// Even malformed quality-bearing entries must not fall into legacy cohorts.
export function isQualityHistory(entry) {
	return record(entry) && (Object.hasOwn(entry, 'quality') ||
		entry.methodology?.version === 2 || Object.hasOwn(entry.methodology ?? {}, 'connectionQuality'))
}

export function hasFullHistoryMeasurement(entry) {
	return record(entry) && nonnegative(entry.download) && nonnegative(entry.upload) &&
		nonnegative(entry.latency?.avg) && typeof entry.timestamp === 'string' &&
		Number.isFinite(Date.parse(entry.timestamp))
}

// Return the validated methodology, not a repaired/coerced copy. Missing
// phase summaries do not invalidate otherwise known measurement metadata.
export function qualityHistoryMetadata(entry) {
	const m = entry?.methodology
	const q = m?.connectionQuality
	const e = m?.endpoints
	const result = entry?.quality
	if (!hasFullHistoryMeasurement(entry) || entry.unit !== 'Mbps' ||
		!exactKeys(m, ['mode', 'version', 'provider', 'durationMs', 'warmupDurationMs',
			'maxDownloadBytes', 'maxUploadBytes', 'maxUploadProbeBytes', 'latencySamples', 'endpoints', 'connectionQuality']) ||
		m.mode !== 'adaptive' || m.version !== 2 || !['cloudflare', 'fast'].includes(m.provider) ||
		entry.provider !== m.provider ||
		!integer(m.durationMs, 250, 30000) || !integer(m.warmupDurationMs, 0, 30000) ||
		!integer(m.maxDownloadBytes, 1, 104857600) || !integer(m.maxUploadBytes, 1, 104857600) ||
		!integer(m.maxUploadProbeBytes, 1, Math.min(8388608, m.maxUploadBytes)) ||
		!integer(m.latencySamples, 1, 100) ||
		!exactKeys(e, ['latency', 'download', 'upload']) ||
		![m.provider, 'custom'].includes(e.latency) || ![m.provider, 'custom'].includes(e.download) ||
		!['cloudflare', 'custom'].includes(e.upload) ||
		!exactKeys(q, ['version', 'enabled', 'sampleIntervalMs', 'probeTimeoutMs', 'maxProbesPerStage',
			'minimumSuccessfulSamples', 'probeMethod', 'probeEndpoint', 'pathRelations']) ||
		q.version !== 1 || q.enabled !== true || q.minimumSuccessfulSamples !== 3 ||
		!integer(q.sampleIntervalMs, 100, 5000) || !integer(q.probeTimeoutMs, 100, 5000) ||
		!integer(q.maxProbesPerStage, 1, 64) || !['head', 'range'].includes(q.probeMethod) ||
		!categories.includes(q.probeEndpoint) || q.probeEndpoint !== e.latency ||
		(e.latency === 'cloudflare' && q.probeMethod !== 'head') ||
		(e.latency === 'fast' && q.probeMethod !== 'range') ||
		!exactKeys(q.pathRelations, ['download', 'upload']) ||
		q.pathRelations.download !== relation(e.latency, e.download) ||
		q.pathRelations.upload !== relation(e.latency, e.upload) ||
		!record(result) || result.version !== 1 || result.unit !== 'ms' ||
		result.probeMethod !== q.probeMethod || result.probeEndpoint !== q.probeEndpoint) return null
	return m
}

// Fast may select a different CDN each run. Custom identity is deliberately
// never persisted. Both are single-run cohorts even if settings match.
export function qualityHistoryKey(entry) {
	const m = qualityHistoryMetadata(entry)
	if (!m || m.provider !== 'cloudflare' || Object.values(m.endpoints).some(value => value === 'custom')) return null
	const q = m.connectionQuality
	return JSON.stringify([m.mode, m.version, m.provider, m.durationMs, m.warmupDurationMs,
		m.maxDownloadBytes, m.maxUploadBytes, m.maxUploadProbeBytes, m.latencySamples,
		m.endpoints.latency, m.endpoints.download, m.endpoints.upload,
		q.version, q.enabled, q.sampleIntervalMs, q.probeTimeoutMs, q.maxProbesPerStage,
		q.minimumSuccessfulSamples, q.probeMethod, q.probeEndpoint, q.pathRelations.download, q.pathRelations.upload])
}

function validPhase(summary, stage, m) {
	const limit = stage === 'idle' ? m.latencySamples : m.connectionQuality.maxProbesPerStage
	if (!record(summary) || summary.status !== 'ok' ||
		!['attempted', 'successful', 'failed', 'discarded'].every(key => integer(summary[key], 0, limit)) ||
		summary.successful < 3 || summary.attempted !== summary.successful + summary.failed + summary.discarded ||
		!fields.every(key => nonnegative(summary[key])) ||
		!['avgMs', 'p50Ms', 'p95Ms'].every(key => summary[key] >= summary.minMs && summary[key] <= summary.maxMs) ||
		summary.p50Ms > summary.p95Ms) return false
	return stage === 'idle' || (summary.loadEndpoint === m.endpoints[stage] &&
		summary.pathRelation === m.connectionQuality.pathRelations[stage])
}

function validDelta(idle, loaded) {
	if (loaded.deltaStatus !== 'ok' || !Number.isFinite(loaded.latencyIncreaseMs)) return false
	// The reported means and reported delta were rounded separately. Allow
	// the contract's 0.02 ms tolerance plus tiny binary64 boundary error.
	return Math.abs(loaded.latencyIncreaseMs - (loaded.avgMs - idle.avgMs)) <= 0.02 + 1e-12
}

export function meanHistoryValues(values) {
	if (!values.length) return null
	let lower = Infinity, upper = -Infinity, sum = 0
	for (const value of values) {
		lower = Math.min(lower, value)
		upper = Math.max(upper, value)
		sum += value
	}
	if (lower === upper) return upper === 0 ? 0 : upper
	const scale = Math.max(Math.abs(lower), Math.abs(upper))
	const average = Number.isFinite(sum) ? sum / values.length :
		scale * (values.reduce((total, value) => total + value / scale, 0) / values.length)
	const bounded = Math.min(upper, Math.max(lower, average))
	return bounded === 0 ? 0 : bounded
}

// Call only on the already-selected cohort. Means are equal-run means of
// reported summaries, not pooled sample percentiles. No trend direction.
export function aggregateQualityHistory(entries) {
	const latest = qualityHistoryMetadata(entries.at(-1))
	if (!latest) return null
	const key = qualityHistoryKey(entries.at(-1))
	const phases = Object.fromEntries(stages.map(stage => [stage, []]))
	const deltas = { download: [], upload: [] }
	for (const entry of key === null ? [entries.at(-1)] : entries) {
		const m = qualityHistoryMetadata(entry)
		if (!m || (key !== null && qualityHistoryKey(entry) !== key)) continue
		const valid = {}
		for (const stage of stages) {
			const summary = entry.quality[stage]
			if (validPhase(summary, stage, m)) {
				phases[stage].push(summary)
				valid[stage] = summary
			}
		}
		for (const stage of ['download', 'upload']) {
			if (valid.idle && valid[stage] && validDelta(valid.idle, valid[stage])) deltas[stage].push(valid[stage].latencyIncreaseMs)
		}
	}
	const result = { version: 1, unit: 'ms', probeEndpoint: latest.connectionQuality.probeEndpoint,
		probeMethod: latest.connectionQuality.probeMethod }
	for (const stage of stages) {
		const summaries = phases[stage]
		result[stage] = { count: summaries.length,
			...Object.fromEntries(fields.map(key => [key, meanHistoryValues(summaries.map(summary => summary[key]))])) }
		if (stage !== 'idle') Object.assign(result[stage], {
			loadEndpoint: latest.endpoints[stage], pathRelation: latest.connectionQuality.pathRelations[stage],
			deltaCount: deltas[stage].length, latencyIncreaseMs: meanHistoryValues(deltas[stage]),
		})
	}
	return result
}
