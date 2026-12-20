// Internal CLI formatter; callers pass the sanitized v1 result only.
export function formatQuality(quality) {
	const lines = [
		'  Connection quality (HTTP ' + (quality.probeMethod === 'range' ? 'one-byte range' : 'HEAD') + '; probe: ' + quality.probeEndpoint + ')',
	]
	for (const [stage, label] of [['idle', 'Idle'], ['download', 'Download-loaded'], ['upload', 'Upload-loaded']]) {
		const summary = quality[stage]
		if (!summary) continue
		lines.push('    ' + label + ': ' + summary.status + ' (' + summary.successful + '/' + summary.attempted +
			' successful; ' + summary.failed + ' failed; ' + summary.discarded + ' discarded)')
		if (summary.status === 'ok') {
			lines.push('      avg ' + summary.avgMs + ' ms | min ' + summary.minMs + ' ms | max ' + summary.maxMs +
				' ms | p50 ' + summary.p50Ms + ' ms | p95 ' + summary.p95Ms + ' ms | jitter ' + summary.jitterMs + ' ms')
		} else lines.push('      Metrics unavailable')
		if (stage !== 'idle') {
			lines.push('      Load: ' + summary.loadEndpoint + ' (' + summary.pathRelation + ')')
			lines.push('      Latency increase: ' + (summary.deltaStatus === 'ok' ?
				(summary.latencyIncreaseMs > 0 ? '+' : '') + summary.latencyIncreaseMs + ' ms' :
				'unavailable (' + summary.deltaStatus + ')'))
		}
	}
	lines.push('    HTTP observations; small-sample p95 is coarse. Load does not prove link saturation.')
	return lines.join('\n')
}
