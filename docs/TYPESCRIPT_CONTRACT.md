# v0.5.0 public API and TypeScript compatibility contract (#104)

Status: accepted in #104 and implemented by #105–108, documented by #109 and accepted for release readiness by [#110](https://github.com/brynmrk/netblip/issues/110#issuecomment-7896163437). v0.5.0 is published and independently registry/provenance verified; see [release evidence](../RELEASE.md#v050-publication-verification-and-finalization). [Packed-consumer acceptance](https://github.com/brynmrk/netblip/issues/108#issuecomment-7885148174) records verified compiler/host/resolution coverage on main `122d4a6cbce1dcd5365c46e1d3efd6f3f4b14915`. Published v0.4.0 remains unchanged and has no bundled types. This contract was defined against audited main `3f4d6d3a3015a664a05c07ec148fb307cab2fd60` ([accepted baseline](https://github.com/brynmrk/netblip/pull/102#issuecomment-7883551581), [CI 50603061121](https://github.com/brynmrk/netblip/actions/runs/50603061121)). Tracker [#103](https://github.com/brynmrk/netblip/issues/103). The TypeScript snippets specify the accepted public surface; see [typed library usage](./TYPESCRIPT_USAGE.md) for examples.

## Scope and source of truth

Keep the native Node.js ESM JavaScript engine, root-only runtime export, CLI, measurement semantics and zero external runtime dependencies. Prefer zero root development dependencies as well. No CommonJS/browser distribution, TS runtime transpilation, new runtime exports, migration of history, or change to existing errors or validation. Audit references: src/index.js (public entry), src/config.js (inputs), src/providers.js (actual provider), src/network.js and adaptive modules (errors/cancellation), src/connection-quality.js (run summaries), src/history.js and src/quality-history.js (persistence/aggregation), [quality contract](./CONNECTION_QUALITY_CONTRACT.md), README, package.json and scripts/packed-consumer.mjs. In particular, types describe the supported valid API, not every malformed JavaScript call the current implementation happens to tolerate.

## Root values and input types

Named values are exactly speedtest, loadHistory, computeTrends; default export is the object containing the same function references. All other names in this document are type-only; no constructors, enums, saveResult, resolveConfig or internal helpers at the root. Export each named type from the root declaration. Functions have a single conservative signature; no generic inference or overload that promises stages or quality based solely on supplied options.

```ts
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
```

Use native AbortController.signal in applications. The structural cancellation contract reflects the caller-signal operations audited in network.js, providers.js, adaptive-download/upload.js and latency-probe.js. Native transport receives internal controller signals where required. Do not reference ambient DOM AbortSignal, import node types in the package declarations, or pull in @types/node as a NetBlip dependency. Signal-like objects must obey native cancellation/event semantics; the structural type cannot prove those semantics. Test assignability of real Node signals in a separate Node-only consumer with explicit Node typings; also test declaration resolution with lib ES2022, types [], no DOM and no Node typings. Null signal and non-native incidental runtime behavior are not part of the typed contract. onProgress is synchronous notification before each selected stage; provider is the actual resolved provider, not necessarily the requested provider. Return value is ignored; thrown callback errors can reject; no promise-await guarantee or extra quality event. Callbacks and signals belong to runtime options, not serialized JSON configuration.

Provider input deliberately uses canonical lowercase literals even though JS accepts case-insensitive provider strings. Runtime result/provider is normalized lowercase. The typed config lists supported keys, not arbitrary pass-through unknown top-level fields (legacy JS ignores many). The current example JSON contains only supported configuration fields; the explanatory // keys in the published v0.4.0 example are not public config options. Optional fields mean omit to inherit; with exactOptionalPropertyTypes enabled explicit undefined is not a general supported override; null is allowed only on URL/history path fields. This is intentional: undefined can overwrite a default rather than inherit. Readonly stage arrays are accepted by the type (normal runtime arrays); do not mutate a stage array during a measurement, including fixed mode. Quality-enabled mode snapshots stages before discovery; do not promise that for legacy mode.

### Defaults, validation and configuration

Precedence is built-ins < selected JSON file < environment < options. File lookup: NETBLIP_CONFIG, project netblip.config.json, then ~/.netbliprc. An explicit config path wins even when parsing fails; malformed/unreadable JSON warns and falls back. Nested adaptive and connectionQuality fields merge individually. Quality layers validate each supplied field even if overridden or disabled; adaptive layers reject unknown keys and validate effective numeric values. Static types cannot enforce finite values, byte/timeout ranges, uniqueness, valid URLs, configuration precedence or conditional constraints.

| Input | Built-in default | Runtime constraint |
| --- | --- | --- |
| provider | cloudflare | cloudflare / fast, case-insensitive JS input |
| measurementMode | fixed | fixed / adaptive |
| latencyUrl / downloadUrl / uploadUrl | null | HTTP(S) string or null (undefined also accepted by JS); adaptive disallows URL credentials |
| latencySamples | 5 | integer 1–100 |
| uploadSizeMB | 10 | finite 1 byte–100 MiB in MiB units; validated even in adaptive |
| stages | latency, download, upload | nonempty unique stage array, executes in supplied order |
| providerTimeoutMs / latencyTimeoutMs | 15000 each | integer 1–300000 ms; latency covers entire batch |
| downloadTimeoutMs / uploadTimeoutMs | 60000 each | integer 1–300000 ms |
| saveHistory | false | boolean; all three stages required |
| historyFile | null | nonempty path or null; default ~/.netblip/history.json |
| signal / onProgress | absent | caller signal / function |
| adaptive.durationMs | 5000 | integer 250–30000 ms |
| adaptive.warmupDurationMs | 0 | integer 0–30000 ms |
| adaptive.maxDownloadBytes | 52428800 | integer 1–104857600 |
| adaptive.maxUploadBytes | 20971520 | integer 1–104857600 attempted bytes |
| adaptive.maxUploadProbeBytes | 8388608 | integer 1–8388608; capped by upload budget |
| connectionQuality.enabled | false | boolean; effective true requires adaptive |
| connectionQuality.sampleIntervalMs | 250 | integer 100–5000 |
| connectionQuality.probeTimeoutMs | 1000 | integer 100–5000 |
| connectionQuality.maxProbesPerStage | 32 | integer 1–64 |

Adaptive duration + warmup must be strictly less than each selected throughput timeout. Numeric quality options alone neither enable quality nor select adaptive. Fixed remains the default. Env suffixes follow existing README/config.js (provider, three URLs, latency samples, upload size, four timeouts, save/history file, measurement mode, adaptive and quality keys); no new env names or JSON schema is introduced. NETBLIP_QUALITY_ENABLED accepts 0/1/true/false; numeric quality environment values are strict decimal digits. Configuration remains validated by runtime.

## Measurement result types

```ts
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
```

Unselected measurements/phases are absent, never filled with zero or null; quality itself absent when disabled. Idle cannot be unsupported; all-failed idle rejects (no returned summary). Selected load summaries may be insufficient, failed or unsupported even if throughput succeeds. Non-ok summary metrics are all null. Delta status ok means signed number (including negative/zero); other statuses null. Delta depends on earlier comparable same-run idle, not simply selection. Counts and bounds remain runtime invariants. The type does not express every cross-field invariant (e.g. ok delta also implies ok loaded summary). No quality grades, packet-loss claim, raw URL or probe samples. No methodology or timestamp on live result; only saved history. Latency is HTTP elapsed time in ms, throughput application goodput in Mbps, not link capacity. Custom URL overrides do not make provider equal custom; endpoint category is separate. _uploadNote is present only for a selected upload when provider supplies a note. See quality contract for exact lifecycle/aggregation limitations.

## History and trends

```ts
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
```

HistoryEntry is the supported valid record subset, not the type of arbitrary persisted data. Current fixed saves omit methodology; explicit legacy fixed mode metadata is recognized. Adaptive v1/v2 store effective settings, not partial user options, including the effective upload probe cap. Full successful quality saves contain all three phases; old readers cannot aggregate v2. Timestamp is ISO date text, not Date. Fixed records never have quality; v1 and v2 cohorts remain separate. No migration, validation function or type predicate is added to runtime. loadHistory only checks top-level array; absent/corrupt/non-array returns []; elements may be arbitrary (including primitives/null, malformed records or future metadata). Consumers validate/narrow unknown entries to supported HistoryEntry before computeTrends; no blind cast. The stricter typed input deliberately excludes unsupported malformed/unknown records even though JS attempts some fallback aggregation; legacy malformed data may throw or produce invalid values. A valid full record has finite nonnegative measurements and valid timestamp; structural typing alone cannot establish those invariants. Oldest/newest are string for valid records, derived from selected cohort order, not independently sorted or guaranteed chronological. Empty/no comparable records can return null. Quality aggregate is optional; zero valid counts yield null metrics/deltas, equal-run means not pooled sample percentiles. No direction for quality. Fast/custom v2 singleton, malformed/unknown metadata isolates record as existing behavior. Preserve legacy throughput/latency trends and no quality mixing.

## Errors

```ts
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
```

Type-only structural interfaces; no exported error class or runtime guard. Catch unknown and narrow by object/Error, code, stage and timeout field as needed; do not assume every rejection is one of these (validation TypeError/RangeError, provider/transport/protocol, history I/O, progress callback and other errors possible). Deadline/abort are separate from planned adaptive stopping; non-cooperative transport cleanup has limitations. Failed/cancelled/partial measurements never save partial results. No change to legacy error text or code.

## Packaging and compiler compatibility policy

Target minimum TypeScript **5.9.3**, contemporary pin **7.1.2** (npm latest tag observed 2026-12-20); these two exact versions are the initial compatibility gates, not an assertion that all intervening/future compiler versions were tested. Older compilers best effort, not supported by this milestone. Pin each exact compiler and its resolved transitive/platform packages in isolated fixture lockfiles; no floating latest/npx fallback, no compiler API dependency. Compiler tool hosts Ubuntu and Windows Node 24, independent of supported runtime matrix Ubuntu Node 18/22/24 and Windows Node 18/24. Explicitly test all three resolution pairs on both pinned compilers: module/moduleResolution Node16/Node16, NodeNext/NodeNext, ESNext/Bundler. ESM package consumer type: module, .ts or .mts, target/lib ES2022, strict true, noEmit true, skipLibCheck false, exactOptionalPropertyTypes true, noUncheckedIndexedAccess true, verbatimModuleSyntax true, resolvePackageJsonExports true. No source aliases, ambient fallback, synthetic CJS target, browser guarantee or legacy node10/classic resolution promise. Bundler is type-resolution coverage only for Node-targeted ESM consumers; no bundler runtime/browser claim. Runtime fixture emits ESM with Node16/NodeNext, runs loopback on supported Node 18 and 24 at least; keep full existing runtime smoke matrix.

Use handwritten src/index.d.ts alongside src/index.js, exported from root via top-level types and conditional exports with types first and default existing JS target. Implemented candidate metadata (#107):

```json
{
	"type": "module",
	"main": "./src/index.js",
	"types": "./src/index.d.ts",
	"exports": {
		".": {
			"types": "./src/index.d.ts",
			"default": "./src/index.js"
		}
	}
}
```

Keep main/bin/files, root-only export, no new subpaths, no CJS condition, no build/install hook. src/ already in allowlist; verify tarball includes all declaration dependencies and LICENSE, no compiler/fixture files. Existing Node behavior, including any version-specific ESM interop, is not expanded or promised. Use type-only imports for type names. Declarations compile with only ES2022 libs and types [] (no DOM/Node ambient dependency); test real Node AbortController in separately locked fixture with compatible @types/node 18.x and 24.x exact pins chosen and recorded in #108, not installed by consumers through NetBlip. Verify package resolution with trace/evidence and strict negative cases; ensure tests fail when declarations are missing or accidentally any. Run tests against installed actual candidate tarball, not checkout aliases. The historical v0.4.0 baseline has no types and uses the legacy string export map. The verified v0.5.0 baseline includes declarations and the ordered conditional map; retain both runtime and strict registry-backed typed checks alongside candidate checks. The exact compiler/host/resolution matrix and Node typing pins were verified in [#108 acceptance](https://github.com/brynmrk/netblip/issues/108#issuecomment-7885148174); no broader compiler/version guarantee is implied.

References: [TypeScript npm versions](https://www.npmjs.com/package/typescript?activeTab=versions), [TypeScript 7.1 announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/), [module resolution](https://www.typescriptlang.org/tsconfig/moduleResolution), [modules reference](https://www.typescriptlang.org/docs/handbook/modules/reference.html).

## Required evidence and sequence

#105 options/results/error declarations; #106 history/trends/default parity; #107 package metadata and packed harness; #108 isolated compiler/consumer gates; #109 compile representative docs; #110 readiness. Require strict positive and negative cases: omitted stages and optional quality, status/delta null narrowing, malformed history unknown, nullable trends, signal assignability, default/named identity, invalid provider/mode/stage/type-only runtime imports, blocked deep imports, and rejection of missing declarations. Separate compiler setup time from native test time. Make typed CI a required aggregate dependency, retain existing runtime gate names and fail closed.

Every PR preserves at least 372 unit tests per environment (1860 total), 20 scheduler, 25 resource, 180 prior, 10 quality-watch regression executions, 10 installs, 40 legacy CLI/API, 10 legacy help, 40 quality CLI/API, 10 quality help, 5 watch, 2 Windows timeout, 5 stalled-CDN environments, package/LICENSE and both audits. New coverage additive; no new skips/failures/cancellations/todo. Keep native test step under 15 seconds target. Tests use local/injected transports. Exact-head full CI and clean Codex review, explicit merge authorization and exact main post-merge CI before closure. The implementation phase retained manifest version and published pin 0.4.0. The separately authorized release-preparation PR changes only the candidate version to 0.5.0; the published pin was retained at 0.4.0 until independent verification and advances to 0.5.0 in finalization. Future merge, tagging and publication require separate approval. #104 defined the contract; implementation and verification are tracked separately.
