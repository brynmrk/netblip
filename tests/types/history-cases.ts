// Compile-only: test the completed root declaration, not an installed package.
// Do not execute these calls or use them as a runtime history validator.
import netblip, { computeTrends, loadHistory, speedtest } from '../../src/index.js'
import type {
	AdaptiveHistoryEntry,
	AdaptiveMethodologyBase,
	AdaptiveMethodologyV1,
	AdaptiveMethodologyV2,
	ConnectionQualityResult,
	ConnectionQualityTrends,
	FixedHistoryEntry,
	FullConnectionQualityResult,
	FullMeasurement,
	HistoryEntry,
	HistoryTrends,
	LoadedQualityPhase,
	LoadedQualityTrend,
	MeasurementTrend,
	QualityHistoryEntry,
	QualityPhaseTrend,
	SavedMeasurement,
	SavedQualityConfig,
	SpeedtestResult,
	TrendDirection,
} from '../../src/index.js'

type Equal<Left, Right> =
	(<Value>() => Value extends Left ? 1 : 2) extends
	(<Value>() => Value extends Right ? 1 : 2) ? true : false
type Expect<Condition extends true> = Condition
type IsAny<Value> = 0 extends (1 & Value) ? true : false

type HistoryContractAssertions = [
	Expect<Equal<keyof typeof import('../../src/index.js'), 'default' | 'speedtest' | 'loadHistory' | 'computeTrends'>>,
	Expect<Equal<keyof typeof netblip, 'speedtest' | 'loadHistory' | 'computeTrends'>>,
	Expect<Equal<typeof netblip.speedtest, typeof speedtest>>,
	Expect<Equal<typeof netblip.loadHistory, typeof loadHistory>>,
	Expect<Equal<typeof netblip.computeTrends, typeof computeTrends>>,
	// Check the optional parameter's value type and allowed arity, not the compiler's tuple representation.
	Expect<Equal<[Parameters<typeof loadHistory>[0], Parameters<typeof loadHistory>['length']], [string | null | undefined, 0 | 1]>>,
	Expect<Equal<ReturnType<typeof loadHistory>, Array<unknown>>>,
	Expect<Equal<IsAny<ReturnType<typeof loadHistory>[number]>, false>>,
	Expect<Equal<Parameters<typeof computeTrends>, [entries: ReadonlyArray<HistoryEntry>]>>,
	Expect<Equal<ReturnType<typeof computeTrends>, HistoryTrends | null>>,
	Expect<Equal<HistoryEntry, FixedHistoryEntry | AdaptiveHistoryEntry | QualityHistoryEntry>>,
	Expect<Equal<FullMeasurement['download'], number>>,
	Expect<Equal<FullMeasurement['upload'], number>>,
	Expect<Equal<FullMeasurement['latency'], NonNullable<SpeedtestResult['latency']>>>,
	Expect<Equal<SavedMeasurement['timestamp'], string>>,
	Expect<Equal<FixedHistoryEntry['methodology'], { mode: 'fixed' } | undefined>>,
	Expect<Equal<FixedHistoryEntry['quality'], undefined>>,
	Expect<Equal<AdaptiveHistoryEntry['quality'], undefined>>,
	Expect<Equal<AdaptiveMethodologyV1['version'], 1>>,
	Expect<Equal<AdaptiveMethodologyV2['version'], 2>>,
	Expect<Equal<AdaptiveMethodologyBase['endpoints']['upload'], 'cloudflare' | 'custom'>>,
	Expect<Equal<SavedQualityConfig['enabled'], true>>,
	Expect<Equal<SavedQualityConfig['version'], 1>>,
	Expect<Equal<SavedQualityConfig['minimumSuccessfulSamples'], 3>>,
	Expect<Equal<FullConnectionQualityResult['idle'], NonNullable<ConnectionQualityResult['idle']>>>,
	Expect<Equal<FullConnectionQualityResult['download'], LoadedQualityPhase>>,
	Expect<Equal<FullConnectionQualityResult['upload'], LoadedQualityPhase>>,
	Expect<Equal<TrendDirection, 'improving' | 'declining' | 'stable'>>,
	Expect<Equal<HistoryTrends['unit'], 'Mbps'>>,
	Expect<Equal<HistoryTrends['oldest'], string>>,
	Expect<Equal<HistoryTrends['newest'], string>>,
	Expect<Equal<HistoryTrends['quality'], ConnectionQualityTrends | undefined>>,
	Expect<Equal<ConnectionQualityTrends['unit'], 'ms'>>,
	Expect<Equal<ConnectionQualityTrends['version'], 1>>,
	Expect<Equal<QualityPhaseTrend['count'], number>>,
	Expect<Equal<QualityPhaseTrend['p95Ms'], number | null>>,
	Expect<Equal<LoadedQualityTrend['deltaCount'], number>>,
	Expect<Equal<LoadedQualityTrend['latencyIncreaseMs'], number | null>>,
	Expect<Equal<IsAny<HistoryEntry>, false>>,
	Expect<Equal<IsAny<HistoryTrends>, false>>,
	Expect<Equal<IsAny<QualityPhaseTrend['avgMs']>, false>>,
]

const saved: SavedMeasurement = {
	unit: 'Mbps',
	provider: 'cloudflare',
	download: 80,
	upload: 20,
	latency: { avg: 12, min: 8, max: 16, jitter: 2 },
	timestamp: '2026-12-20T00:00:00.000Z',
}
const full: FullMeasurement = saved
const fixed: FixedHistoryEntry = {
	unit: saved.unit, provider: saved.provider, download: saved.download,
	upload: saved.upload, latency: saved.latency, timestamp: saved.timestamp,
	methodology: { mode: 'fixed' },
}
const legacyWithoutMetadata: FixedHistoryEntry = {
	unit: saved.unit, provider: saved.provider, download: saved.download,
	upload: saved.upload, latency: saved.latency, timestamp: saved.timestamp,
}

const effective: AdaptiveMethodologyBase = {
	mode: 'adaptive',
	provider: 'cloudflare',
	latencySamples: 5,
	durationMs: 5000,
	warmupDurationMs: 0,
	maxDownloadBytes: 52428800,
	maxUploadBytes: 20971520,
	maxUploadProbeBytes: 8388608,
	endpoints: { latency: 'cloudflare', download: 'cloudflare', upload: 'cloudflare' },
}
const v1: AdaptiveMethodologyV1 = { ...effective, version: 1 }
const adaptive: AdaptiveHistoryEntry = { ...legacyWithoutMetadata, methodology: v1 }

const savedQualityConfig: SavedQualityConfig = {
	version: 1,
	enabled: true,
	sampleIntervalMs: 250,
	probeTimeoutMs: 1000,
	maxProbesPerStage: 32,
	minimumSuccessfulSamples: 3,
	probeMethod: 'head',
	probeEndpoint: 'cloudflare',
	pathRelations: { download: 'same-provider', upload: 'same-provider' },
}
const v2: AdaptiveMethodologyV2 = { ...effective, version: 2, connectionQuality: savedQualityConfig }
const idle = {
	status: 'ok', attempted: 5, successful: 5, failed: 0, discarded: 0,
	avgMs: 10, minMs: 8, maxMs: 12, p50Ms: 10, p95Ms: 12, jitterMs: 1,
} as const
const loaded: LoadedQualityPhase = {
	...idle,
	loadEndpoint: 'cloudflare',
	pathRelation: 'same-provider',
	deltaStatus: 'ok',
	latencyIncreaseMs: -1,
}
const unavailable: LoadedQualityPhase = {
	status: 'insufficient', attempted: 0, successful: 0, failed: 0, discarded: 0,
	avgMs: null, minMs: null, maxMs: null, p50Ms: null, p95Ms: null, jitterMs: null,
	loadEndpoint: 'cloudflare', pathRelation: 'same-provider',
	deltaStatus: 'insufficient-loaded', latencyIncreaseMs: null,
}
const fullQuality: FullConnectionQualityResult = {
	version: 1, unit: 'ms', probeEndpoint: 'cloudflare', probeMethod: 'head',
	idle, download: loaded, upload: unavailable,
}
const qualityEntry: QualityHistoryEntry = { ...legacyWithoutMetadata, methodology: v2, quality: fullQuality }
const entries: ReadonlyArray<HistoryEntry> = [legacyWithoutMetadata, fixed, adaptive, qualityEntry]
const trends: HistoryTrends | null = computeTrends(entries)
const empty: HistoryTrends | null = computeTrends([])
const readonlyTuple = computeTrends([legacyWithoutMetadata, qualityEntry] as const)
const defaultResult: Promise<SpeedtestResult> = netblip.speedtest({ stages: ['download'] })
const defaultTrends: HistoryTrends | null = netblip.computeTrends(entries)
const raw: Array<unknown> = loadHistory()
const rawPath: Array<unknown> = loadHistory('history.json')
const rawDefault: Array<unknown> = netblip.loadHistory(null)

// A caller supplies a real validator; NetBlip does not export or implement one.
// This declaration illustrates narrowing, not a claim to validate arbitrary JSON.
declare function isSupportedHistoryEntry(value: unknown): value is HistoryEntry
const validated = raw.filter(isSupportedHistoryEntry)
const validatedTrends = computeTrends(validated)
const firstRaw: unknown = raw[0]
const arbitraryRaw: Array<unknown> = [null, 1, 'text', { methodology: { version: 99 } }]

const metric: MeasurementTrend = { avg: 1, min: 0, max: 2, trend: 'stable' }
const phaseAggregate: QualityPhaseTrend = {
	count: 0, avgMs: null, minMs: null, maxMs: null, p50Ms: null, p95Ms: null, jitterMs: null,
}
const loadedAggregate: LoadedQualityTrend = {
	...phaseAggregate, loadEndpoint: 'cloudflare', pathRelation: 'same-provider',
	deltaCount: 0, latencyIncreaseMs: null,
}
const qualityAggregate: ConnectionQualityTrends = {
	version: 1, unit: 'ms', probeEndpoint: 'cloudflare', probeMethod: 'head',
	idle: phaseAggregate, download: loadedAggregate, upload: loadedAggregate,
}
const baseTrend: HistoryTrends = {
	count: 1, oldest: saved.timestamp, newest: saved.timestamp,
	download: metric, upload: metric, latency: metric, unit: 'Mbps',
}
const withQuality: HistoryTrends = { ...baseTrend, quality: qualityAggregate }
if (trends !== null) {
	const direction: TrendDirection = trends.latency.trend
	const date: string = trends.oldest
	if (trends.quality) {
		const mean: number | null = trends.quality.download.latencyIncreaseMs
		const count: number = trends.quality.download.deltaCount
		void mean
		void count
	}
	void direction
	void date
}

function checkHistory(entry: HistoryEntry) {
	if (entry.quality !== undefined) {
		const quality: FullConnectionQualityResult = entry.quality
		const methodology: AdaptiveMethodologyV2 = entry.methodology
		const version: 2 = methodology.version
		void quality
		void version
	}
}

function checkRawAndTrends() {
	// @ts-expect-error raw entries are unknown
	const firstEntry: HistoryEntry = raw[0]
	// @ts-expect-error raw arrays require validation
	computeTrends(raw)
	// @ts-expect-error default function has the same conservative input
	netblip.computeTrends(arbitraryRaw)
	// @ts-expect-error do not read properties before narrowing unknown
	raw[0].timestamp
	// @ts-expect-error result may be null even for nonempty inputs
	const required: HistoryTrends = computeTrends(entries)
	// @ts-expect-error optional aggregate needs narrowing
	const aggregate: ConnectionQualityTrends = baseTrend.quality
	// @ts-expect-error quality metrics may be null
	const mean: number = phaseAggregate.avgMs
	// @ts-expect-error loaded delta mean may be null
	const delta: number = loadedAggregate.latencyIncreaseMs
	// @ts-expect-error quality aggregates do not have run status
	phaseAggregate.status
	// @ts-expect-error quality aggregates do not have trend direction
	loadedAggregate.trend
	void firstEntry
	void required
	void aggregate
	void mean
	void delta
}

// @ts-expect-error paths are strings or null
loadHistory(123)
// @ts-expect-error computeTrends takes an array
computeTrends(null)
// @ts-expect-error missing full measurement fields
computeTrends([{ unit: 'Mbps', provider: 'cloudflare', timestamp: saved.timestamp }])
// @ts-expect-error live partial result is not a saved history record
computeTrends([{} as SpeedtestResult])
// @ts-expect-error timestamp is persisted text, not Date
const dateEntry: HistoryEntry = { ...legacyWithoutMetadata, timestamp: new Date() }
// @ts-expect-error effective adaptive fields must all exist
const partialMethodology: AdaptiveMethodologyV1 = { mode: 'adaptive', version: 1 }
// @ts-expect-error upload endpoint is never fast
const invalidEndpoint: AdaptiveMethodologyV1 = { ...v1, endpoints: { ...v1.endpoints, upload: 'fast' } }
// @ts-expect-error unknown methodology versions are not validated records
const unknownVersion: HistoryEntry = { ...legacyWithoutMetadata, methodology: { ...v1, version: 99 } }
// @ts-expect-error saved quality config must be enabled
const disabledConfig: SavedQualityConfig = { ...savedQualityConfig, enabled: false }
// @ts-expect-error saved quality methodology requires all effective settings
const incompleteConfig: SavedQualityConfig = { enabled: true, version: 1 }
// @ts-expect-error quality methodology requires quality metadata
const incompleteV2: AdaptiveMethodologyV2 = { ...effective, version: 2 }
// @ts-expect-error v1 does not accept v2 metadata
const v1WithQuality: AdaptiveMethodologyV1 = { ...v1, connectionQuality: savedQualityConfig }
// @ts-expect-error fixed history cannot have quality
const fixedWithQuality: FixedHistoryEntry = { ...legacyWithoutMetadata, quality: fullQuality }
// @ts-expect-error adaptive v1 cannot have quality
const adaptiveWithQuality: AdaptiveHistoryEntry = { ...adaptive, quality: fullQuality }
// @ts-expect-error saved v2 requires all phases
const partialSavedQuality: FullConnectionQualityResult = { version: 1, unit: 'ms', probeEndpoint: 'cloudflare', probeMethod: 'head', idle }
// @ts-expect-error v2 record requires quality
const missingQuality: QualityHistoryEntry = { ...legacyWithoutMetadata, methodology: v2 }
// @ts-expect-error invalid trend direction
const badTrend: MeasurementTrend = { ...metric, trend: 'flat' }
// @ts-expect-error trend timestamps are text
const badOldest: HistoryTrends = { ...baseTrend, oldest: 1 }
// @ts-expect-error throughput trend unit is literal
const badUnit: HistoryTrends = { ...baseTrend, unit: 'ms' }
// @ts-expect-error quality aggregate unit is literal
const badQualityUnit: ConnectionQualityTrends = { ...qualityAggregate, unit: 'Mbps' }
// @ts-expect-error quality aggregate version is literal
const badQualityVersion: ConnectionQualityTrends = { ...qualityAggregate, version: 2 }
// @ts-expect-error aggregate requires loaded delta count
const incompleteLoadedAggregate: LoadedQualityTrend = { ...phaseAggregate, loadEndpoint: 'cloudflare', pathRelation: 'same-provider', latencyIncreaseMs: null }
// @ts-expect-error omitted aggregate is not null
const nullQuality: HistoryTrends = { ...baseTrend, quality: null }
// @ts-expect-error no new runtime export
netblip.saveResult
// @ts-expect-error type-only history declarations are not constructors
new HistoryEntry()
