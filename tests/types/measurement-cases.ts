// Compile-only measurement fixtures through the completed root declaration.
// Installed packed-consumer resolution remains a later issue.
import type {
	AbortSignalLike, AdaptiveOptions, ConnectionQualityOptions,
	ConnectionQualityResult, DeltaStatus, ErrorStage, IdleQualityPhase,
	LatencyResult, LoadedQualityPhase, MeasurementMode, MeasurementStage,
	NetblipAbortError, NetblipConfig, NetblipMeasurementError,
	NetblipNoSampleError, NetblipTimeoutError, PathRelation, ProbeEndpoint,
	ProbeMethod, ProgressEvent, Provider, QualityCounts, QualityMetrics,
	QualityPhase, QualityStatus, SpeedtestOptions, SpeedtestResult,
	speedtest as declaredSpeedtest,
} from '../../src/index.js'

declare const speedtest: typeof declaredSpeedtest

type Equal<Left, Right> =
	(<Value>() => Value extends Left ? 1 : 2) extends
	(<Value>() => Value extends Right ? 1 : 2) ? true : false
type Expect<Condition extends true> = Condition
type IsAny<Value> = 0 extends (1 & Value) ? true : false

type ContractAssertions = [
	Expect<Equal<Provider, 'cloudflare' | 'fast'>>,
	Expect<Equal<MeasurementMode, 'fixed' | 'adaptive'>>,
	Expect<Equal<MeasurementStage, 'latency' | 'download' | 'upload'>>,
	Expect<Equal<ErrorStage, MeasurementStage | 'provider'>>,
	Expect<Equal<ProbeEndpoint, Provider | 'custom'>>,
	Expect<Equal<ProbeMethod, 'head' | 'range'>>,
	Expect<Equal<PathRelation, 'same-provider' | 'different-provider' | 'custom-or-unknown'>>,
	Expect<Equal<QualityStatus, 'ok' | 'insufficient' | 'failed' | 'unsupported'>>,
	Expect<Equal<DeltaStatus, 'ok' | 'no-idle' | 'idle-after-load' | 'insufficient-idle' | 'insufficient-loaded' | 'incomparable'>>,
	// Check the optional parameter's value type and allowed arity, not the compiler's tuple representation.
	Expect<Equal<[Parameters<typeof speedtest>[0], Parameters<typeof speedtest>['length']], [SpeedtestOptions | undefined, 0 | 1]>>,
	Expect<Equal<ReturnType<typeof speedtest>, Promise<SpeedtestResult>>>,
	Expect<Equal<SpeedtestResult['download'], number | undefined>>,
	Expect<Equal<SpeedtestResult['upload'], number | undefined>>,
	Expect<Equal<SpeedtestResult['latency'], LatencyResult | undefined>>,
	Expect<Equal<SpeedtestResult['quality'], ConnectionQualityResult | undefined>>,
	Expect<Equal<SpeedtestResult['_uploadNote'], string | undefined>>,
	Expect<Equal<SpeedtestResult['unit'], 'Mbps'>>,
	Expect<Equal<SpeedtestResult['provider'], Provider>>,
	Expect<Equal<ConnectionQualityResult['version'], 1>>,
	Expect<Equal<ConnectionQualityResult['unit'], 'ms'>>,
	Expect<Equal<ConnectionQualityResult['idle'], IdleQualityPhase | undefined>>,
	Expect<Equal<ConnectionQualityResult['download'], LoadedQualityPhase | undefined>>,
	Expect<Equal<ConnectionQualityResult['upload'], LoadedQualityPhase | undefined>>,
	Expect<Equal<ProgressEvent['provider'], Provider>>,
	Expect<Equal<AbortSignalLike['reason'], unknown>>,
	Expect<Equal<IsAny<SpeedtestOptions>, false>>,
	Expect<Equal<IsAny<SpeedtestResult>, false>>,
	Expect<Equal<IsAny<ConnectionQualityResult>, false>>,
	Expect<Equal<IsAny<QualityPhase['avgMs']>, false>>,
	Expect<Equal<IsAny<LoadedQualityPhase['latencyIncreaseMs']>, false>>,
	Expect<Equal<NetblipMeasurementError['code'], 'NETBLIP_TIMEOUT' | 'NETBLIP_ABORTED' | 'NETBLIP_NO_SAMPLE'>>,
]

const adaptive = {
	durationMs: 1500,
	warmupDurationMs: 100,
	maxDownloadBytes: 2097152,
	maxUploadBytes: 2097152,
	maxUploadProbeBytes: 262144,
} satisfies AdaptiveOptions

const qualityOptions = {
	enabled: true,
	sampleIntervalMs: 250,
	probeTimeoutMs: 1000,
	maxProbesPerStage: 16,
} satisfies ConnectionQualityOptions

const config = {
	provider: 'fast',
	measurementMode: 'adaptive',
	adaptive,
	connectionQuality: qualityOptions,
	latencyUrl: null,
	downloadUrl: 'https://example.invalid/download',
	uploadUrl: null,
	latencySamples: 3,
	uploadSizeMB: 1,
	stages: ['latency', 'download', 'upload'] as const,
	providerTimeoutMs: 15000,
	latencyTimeoutMs: 15000,
	downloadTimeoutMs: 60000,
	uploadTimeoutMs: 60000,
	saveHistory: true,
	historyFile: null,
} satisfies NetblipConfig

// No DOM or Node ambient declarations are needed for the package type.
declare const signal: AbortSignalLike
const options: SpeedtestOptions = {
	...config,
	signal,
	onProgress(event) {
		const stage: MeasurementStage = event.stage
		const provider: Provider = event.provider
		void stage
		void provider
	},
}

const structuralSignal: AbortSignalLike = {
	aborted: false,
	reason: undefined,
	addEventListener(type, listener, options) {
		const event: 'abort' = type
		const once: boolean | undefined = options?.once
		void event
		void once
		void listener
	},
	removeEventListener(type, listener) {
		void type
		void listener
	},
}

const defaultRun: Promise<SpeedtestResult> = speedtest()
const fixedRun = speedtest({ measurementMode: 'fixed', provider: 'cloudflare' })
const adaptiveRun = speedtest(options)
const partialRun = speedtest({ stages: ['download'] as const, signal: structuralSignal })
const inheritedQuality = speedtest({ connectionQuality: { enabled: true } })
const disabledQuality = speedtest({ connectionQuality: { enabled: false } })
const partialConfig = speedtest({ adaptive: { maxDownloadBytes: 1 }, connectionQuality: { maxProbesPerStage: 1 } })

declare const result: SpeedtestResult
const download: number | undefined = result.download
const upload: number | undefined = result.upload
const latency: LatencyResult | undefined = result.latency
const note: string | undefined = result._uploadNote
const quality: ConnectionQualityResult | undefined = result.quality
const minimal: SpeedtestResult = { unit: 'Mbps', provider: 'cloudflare' }
const partial: SpeedtestResult = { ...minimal, download: 1 }
const fixedLatency: LatencyResult = { avg: 1, min: 0, max: 2, jitter: 0.5 }

const counts: QualityCounts = { attempted: 3, successful: 3, failed: 0, discarded: 0 }
const metrics: QualityMetrics<number> = { avgMs: 2, minMs: 1, maxMs: 3, p50Ms: 2, p95Ms: 3, jitterMs: 0.5 }
const nullMetrics: QualityMetrics<null> = { avgMs: null, minMs: null, maxMs: null, p50Ms: null, p95Ms: null, jitterMs: null }
const okIdle: IdleQualityPhase = { ...counts, ...metrics, status: 'ok' }
const insufficientIdle: IdleQualityPhase = { ...counts, ...nullMetrics, status: 'insufficient', successful: 2, discarded: 1 }
const loaded: LoadedQualityPhase = {
	...counts, ...metrics, status: 'ok', loadEndpoint: 'cloudflare', pathRelation: 'different-provider',
	deltaStatus: 'ok', latencyIncreaseMs: -2,
}
const unsupported: LoadedQualityPhase = {
	...nullMetrics, attempted: 0, successful: 0, failed: 0, discarded: 0,
	status: 'unsupported', loadEndpoint: 'custom', pathRelation: 'custom-or-unknown',
	deltaStatus: 'insufficient-loaded', latencyIncreaseMs: null,
}
const fullQuality: ConnectionQualityResult = {
	version: 1, unit: 'ms', probeEndpoint: 'fast', probeMethod: 'range',
	idle: okIdle, download: loaded, upload: unsupported,
}
const partialQuality: ConnectionQualityResult = {
	version: 1, unit: 'ms', probeEndpoint: 'cloudflare', probeMethod: 'head',
	download: { ...loaded, pathRelation: 'same-provider', deltaStatus: 'no-idle', latencyIncreaseMs: null },
}
const complete: SpeedtestResult = { ...minimal, upload: 1, download: 1, latency: fixedLatency, quality: fullQuality }

function checkPhase(phase: QualityPhase) {
	if (phase.status === 'ok') {
		const avg: number = phase.avgMs
		const percentile: number = phase.p95Ms
		// @ts-expect-error ok metrics are numeric, not null
		const unavailable: null = phase.jitterMs
		void avg
		void percentile
		void unavailable
	} else {
		const unavailable: null = phase.avgMs
		// @ts-expect-error unavailable metrics are null, not numbers
		const avg: number = phase.p50Ms
		void unavailable
		void avg
	}
}

function checkLoaded(phase: LoadedQualityPhase) {
	if (phase.deltaStatus === 'ok') {
		const delta: number = phase.latencyIncreaseMs
		void delta
	} else {
		const delta: null = phase.latencyIncreaseMs
		// @ts-expect-error unavailable delta is not a number
		const signed: number = phase.latencyIncreaseMs
		void delta
		void signed
	}
}
if (quality?.idle) checkPhase(quality.idle)
if (quality?.download) checkLoaded(quality.download)

function checkError(error: NetblipMeasurementError) {
	switch (error.code) {
		case 'NETBLIP_TIMEOUT': {
			const timeout: NetblipTimeoutError = error
			const ms: number = timeout.timeoutMs
			void ms
			break
		}
		case 'NETBLIP_ABORTED': {
			const abort: NetblipAbortError = error
			const cause: unknown = abort.cause
			void cause
			break
		}
		case 'NETBLIP_NO_SAMPLE': {
			const noSample: NetblipNoSampleError = error
			const stage: 'download' | 'upload' = noSample.stage
			void stage
			break
		}
		default: {
			const exhaustive: never = error
			void exhaustive
		}
	}
}

async function checkConservativeReturn() {
	const selected = await speedtest({ stages: ['download'], measurementMode: 'adaptive', connectionQuality: { enabled: true } })
	// @ts-expect-error no stage-dependent overload promises a download
	const requiredDownload: number = selected.download
	// @ts-expect-error explicit enabled option does not promise quality
	const requiredQuality: ConnectionQualityResult = selected.quality
	// @ts-expect-error omitted options may still inherit a partial run
	const fullUpload: number = (await speedtest()).upload
	void requiredDownload
	void requiredQuality
	void fullUpload
}

// Invalid typed calls (runtime still validates ranges, ordering, duplicates,
// merged-mode constraints and valid URLs; no false type-level guarantee).
// @ts-expect-error canonical provider spelling only
speedtest({ provider: 'FAST' })
// @ts-expect-error unsupported provider
speedtest({ provider: 'custom' })
// @ts-expect-error invalid mode
speedtest({ measurementMode: 'automatic' })
// @ts-expect-error invalid stage
speedtest({ stages: ['ping'] })
// @ts-expect-error invalid numeric input
speedtest({ latencySamples: '5' })
// @ts-expect-error unknown adaptive option
speedtest({ adaptive: { bytes: 100 } })
// @ts-expect-error invalid adaptive setting
speedtest({ adaptive: { durationMs: '1500' } })
// @ts-expect-error quality enabled must be boolean
speedtest({ connectionQuality: { enabled: 'true' } })
// @ts-expect-error unknown quality key
speedtest({ connectionQuality: { intervalMs: 250 } })
// @ts-expect-error null nested options invalid
speedtest({ adaptive: null })
// @ts-expect-error null quality object invalid
speedtest({ connectionQuality: null })
// @ts-expect-error null stage array invalid
speedtest({ stages: null })
// @ts-expect-error path must be a string or null
speedtest({ historyFile: 123 })
// @ts-expect-error explicit undefined is not an inherited option
speedtest({ historyFile: undefined })
// @ts-expect-error explicit undefined nested option is not supported
speedtest({ connectionQuality: { enabled: undefined } })
// @ts-expect-error not a structural abort signal
speedtest({ signal: { aborted: false } })
// @ts-expect-error null signal excluded by contract
speedtest({ signal: null })
// @ts-expect-error invalid callback type
speedtest({ onProgress: (event: string) => void event })
// @ts-expect-error signal is runtime-only
const badConfig: NetblipConfig = { signal }
// @ts-expect-error callback is runtime-only
const badCallbackConfig: NetblipConfig = { onProgress() {} }
// @ts-expect-error result units are literal
const badUnit: SpeedtestResult = { unit: 'ms', provider: 'cloudflare' }
// @ts-expect-error provider cannot be a custom endpoint category
const badProvider: SpeedtestResult = { unit: 'Mbps', provider: 'custom' }
// @ts-expect-error omitted stage is not null
const badDownload: SpeedtestResult = { ...minimal, download: null }
// @ts-expect-error omitted quality is not null
const badQuality: SpeedtestResult = { ...minimal, quality: null }
// @ts-expect-error idle cannot be unsupported
const badIdle: IdleQualityPhase = { ...counts, ...nullMetrics, status: 'unsupported' }
// @ts-expect-error all-failed idle rejects, not a returned phase
const failedIdle: IdleQualityPhase = { ...counts, ...nullMetrics, status: 'failed' }
// @ts-expect-error non-ok metrics cannot be numeric
const badPhase: QualityPhase = { ...counts, ...metrics, status: 'failed' }
// @ts-expect-error ok metrics cannot be null
const badOk: QualityPhase = { ...counts, ...nullMetrics, status: 'ok' }
// @ts-expect-error unavailable delta must be null
const badDelta: LoadedQualityPhase = { ...loaded, deltaStatus: 'no-idle' }
// @ts-expect-error ok delta must be numeric
const badOkDelta: LoadedQualityPhase = { ...loaded, latencyIncreaseMs: null }
// @ts-expect-error invalid quality version
const badVersion: ConnectionQualityResult = { ...fullQuality, version: 2 }
// @ts-expect-error timeout error requires timeoutMs
const badTimeout: NetblipTimeoutError = { name: 'Error', message: 'timeout', code: 'NETBLIP_TIMEOUT', stage: 'provider' }
// @ts-expect-error no-sample errors only occur in throughput stages
const badNoSample: NetblipNoSampleError = { name: 'Error', message: 'no sample', code: 'NETBLIP_NO_SAMPLE', stage: 'latency' }
// @ts-expect-error structural error interfaces are not runtime constructors
new NetblipTimeoutError()
