// Public root declaration for the accepted #104 contract (#105, #106).
// Package metadata and packed-consumer resolution are handled in #107–108.
import type {
	AdaptiveOptions,
	ConnectionQualityOptions,
	ConnectionQualityResult,
	IdleQualityPhase,
	LatencyResult,
	LoadedQualityPhase,
	PathRelation,
	ProbeEndpoint,
	ProbeMethod,
	Provider,
	QualityMetrics,
	SpeedtestResult,
	speedtest,
} from './measurement-types.js'

export * from './measurement-types.js'

export interface FullMeasurement extends SpeedtestResult {
	download: number
	upload: number
	latency: LatencyResult
}
export interface SavedMeasurement extends FullMeasurement {
	timestamp: string
}
export interface AdaptiveMethodologyBase extends Required<AdaptiveOptions> {
	mode: 'adaptive'
	provider: Provider
	latencySamples: number
	endpoints: {
		latency: ProbeEndpoint
		download: ProbeEndpoint
		upload: 'cloudflare' | 'custom'
	}
}
export interface AdaptiveMethodologyV1 extends AdaptiveMethodologyBase {
	version: 1
}
export interface SavedQualityConfig extends Required<ConnectionQualityOptions> {
	version: 1
	enabled: true
	minimumSuccessfulSamples: 3
	probeMethod: ProbeMethod
	probeEndpoint: ProbeEndpoint
	pathRelations: { download: PathRelation; upload: PathRelation }
}
export interface AdaptiveMethodologyV2 extends AdaptiveMethodologyBase {
	version: 2
	connectionQuality: SavedQualityConfig
}
export interface FullConnectionQualityResult extends ConnectionQualityResult {
	idle: IdleQualityPhase
	download: LoadedQualityPhase
	upload: LoadedQualityPhase
}
export interface FixedHistoryEntry extends SavedMeasurement {
	methodology?: { mode: 'fixed' }
	quality?: never
}
export interface AdaptiveHistoryEntry extends SavedMeasurement {
	methodology: AdaptiveMethodologyV1
	quality?: never
}
export interface QualityHistoryEntry extends SavedMeasurement {
	methodology: AdaptiveMethodologyV2
	quality: FullConnectionQualityResult
}
export type HistoryEntry = FixedHistoryEntry | AdaptiveHistoryEntry | QualityHistoryEntry

export type TrendDirection = 'improving' | 'declining' | 'stable'
export interface MeasurementTrend {
	avg: number
	min: number
	max: number
	trend: TrendDirection
}
export interface QualityPhaseTrend extends QualityMetrics {
	count: number
}
export interface LoadedQualityTrend extends QualityPhaseTrend {
	loadEndpoint: ProbeEndpoint
	pathRelation: PathRelation
	deltaCount: number
	latencyIncreaseMs: number | null
}
export interface ConnectionQualityTrends {
	version: 1
	unit: 'ms'
	probeEndpoint: ProbeEndpoint
	probeMethod: ProbeMethod
	idle: QualityPhaseTrend
	download: LoadedQualityTrend
	upload: LoadedQualityTrend
}
export interface HistoryTrends {
	count: number
	oldest: string
	newest: string
	download: MeasurementTrend
	upload: MeasurementTrend
	latency: MeasurementTrend
	unit: 'Mbps'
	quality?: ConnectionQualityTrends
}
export function loadHistory(path?: string | null): Array<unknown>
export function computeTrends(entries: ReadonlyArray<HistoryEntry>): HistoryTrends | null

declare const netblip: {
	speedtest: typeof speedtest
	loadHistory: typeof loadHistory
	computeTrends: typeof computeTrends
}
export default netblip
