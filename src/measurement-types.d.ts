// Measurement portion of the accepted TypeScript contract (#104, #105).
// Declaration-only staging module: no corresponding runtime subpath.
// #106 completes the root declaration; #107 wires package types/exports.
export type Provider = 'cloudflare' | 'fast'
export type MeasurementMode = 'fixed' | 'adaptive'
export type MeasurementStage = 'latency' | 'download' | 'upload'
export type ErrorStage = MeasurementStage | 'provider'

export interface AdaptiveOptions {
	durationMs?: number
	warmupDurationMs?: number
	maxDownloadBytes?: number
	maxUploadBytes?: number
	maxUploadProbeBytes?: number
}

export interface ConnectionQualityOptions {
	enabled?: boolean
	sampleIntervalMs?: number
	probeTimeoutMs?: number
	maxProbesPerStage?: number
}

export interface NetblipConfig {
	provider?: Provider
	measurementMode?: MeasurementMode
	adaptive?: AdaptiveOptions
	connectionQuality?: ConnectionQualityOptions
	latencyUrl?: string | null
	downloadUrl?: string | null
	uploadUrl?: string | null
	latencySamples?: number
	uploadSizeMB?: number
	stages?: ReadonlyArray<MeasurementStage>
	providerTimeoutMs?: number
	latencyTimeoutMs?: number
	downloadTimeoutMs?: number
	uploadTimeoutMs?: number
	saveHistory?: boolean
	historyFile?: string | null
}

export interface ProgressEvent {
	stage: MeasurementStage
	provider: Provider
}

export interface AbortSignalLike {
	readonly aborted: boolean
	readonly reason: unknown
	addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void
	removeEventListener(type: 'abort', listener: () => void): void
}

export interface SpeedtestOptions extends NetblipConfig {
	signal?: AbortSignalLike
	onProgress?: (event: ProgressEvent) => void
}

export function speedtest(options?: SpeedtestOptions): Promise<SpeedtestResult>

export interface LatencyResult {
	avg: number
	min: number
	max: number
	jitter: number
}
export type ProbeEndpoint = Provider | 'custom'
export type ProbeMethod = 'head' | 'range'
export type PathRelation = 'same-provider' | 'different-provider' | 'custom-or-unknown'
export type QualityStatus = 'ok' | 'insufficient' | 'failed' | 'unsupported'
export type DeltaStatus =
	| 'ok' | 'no-idle' | 'idle-after-load' | 'insufficient-idle'
	| 'insufficient-loaded' | 'incomparable'

export interface QualityMetrics<Value extends number | null = number | null> {
	avgMs: Value
	minMs: Value
	maxMs: Value
	p50Ms: Value
	p95Ms: Value
	jitterMs: Value
}
export interface QualityCounts {
	attempted: number
	successful: number
	failed: number
	discarded: number
}
export type QualityPhase = QualityCounts & (
	| ({ status: 'ok' } & QualityMetrics<number>)
	| ({ status: Exclude<QualityStatus, 'ok'> } & QualityMetrics<null>)
)
export type IdleQualityPhase = QualityCounts & (
	| ({ status: 'ok' } & QualityMetrics<number>)
	| ({ status: 'insufficient' } & QualityMetrics<null>)
)
export type LoadedQualityPhase = QualityPhase & {
	loadEndpoint: ProbeEndpoint
	pathRelation: PathRelation
} & (
	| { deltaStatus: 'ok'; latencyIncreaseMs: number }
	| { deltaStatus: Exclude<DeltaStatus, 'ok'>; latencyIncreaseMs: null }
)
export interface ConnectionQualityResult {
	version: 1
	unit: 'ms'
	probeEndpoint: ProbeEndpoint
	probeMethod: ProbeMethod
	idle?: IdleQualityPhase
	download?: LoadedQualityPhase
	upload?: LoadedQualityPhase
}
export interface SpeedtestResult {
	unit: 'Mbps'
	provider: Provider
	download?: number
	upload?: number
	latency?: LatencyResult
	_uploadNote?: string
	quality?: ConnectionQualityResult
}

export interface NetblipTimeoutError extends Error {
	code: 'NETBLIP_TIMEOUT'
	stage: ErrorStage
	timeoutMs: number
}
export interface NetblipAbortError extends Error {
	code: 'NETBLIP_ABORTED'
	stage: ErrorStage
	cause?: unknown
}
export interface NetblipNoSampleError extends Error {
	code: 'NETBLIP_NO_SAMPLE'
	stage: 'download' | 'upload'
}
export type NetblipMeasurementError =
	| NetblipTimeoutError | NetblipAbortError | NetblipNoSampleError
