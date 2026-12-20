# Typed library usage (v0.5.0)

**Release boundary:** npm `netblip@0.4.0` is the published JavaScript ESM package and does not ship declarations. The versioned v0.5.0 release candidate implements the accepted [TypeScript contract](./TYPESCRIPT_CONTRACT.md). Until publication and independent verification, use the local tarball; after verification, install the exact registry version with `npm install netblip@0.5.0`. Do not assume the public npm latest tag contains the types. Runtime behavior, CLI, methodology and zero runtime dependencies remain unchanged.

## Install the local candidate

From a checkout of the candidate, create an archive without install/build scripts:

```sh
npm pack --ignore-scripts
```

Copy the resulting `netblip-0.5.0.tgz` into a separate consumer directory. For example, in that directory:

```sh
npm init -y
npm pkg set type=module
npm install --ignore-scripts --save-exact ./netblip-0.5.0.tgz
```

Before v0.5.0 publication, do not substitute published v0.4.0 for the local candidate: it lacks the declarations. After publication, verify the exact registry artifact and provenance before replacing the candidate with the published version. For development inside the checkout, `npm run check --prefix tests/types` after `npm ci --prefix tests/types --ignore-scripts` checks the source fixture only; it is not installed-package evidence.

## Compiler and runtime support

Accepted [#108 evidence](https://github.com/brynmrk/netblip/issues/108#issuecomment-7885148174) verifies TypeScript 5.9.3 (minimum) and 7.1.2 on Ubuntu and Windows Node 24 compiler hosts. Runtime CI covers Ubuntu Node 18/22/24 and Windows Node 18/24, including emitted ESM on Node 18 and 24. Node16/Node16, NodeNext/NodeNext and ESNext/Bundler are verified module/moduleResolution pairs; Bundler is a type-resolution check, not a browser or bundler-runtime guarantee. Other compiler versions have not been certified by this matrix.

For a Node ESM consumer, install your own compiler and Node typings (not dependencies of NetBlip). The exact isolated fixture pins are 5.9.3 or 7.1.2, `@types/node` 18.19.130 or 24.10.1 with `undici-types` 5.26.5 or 7.16.0 respectively. For example, for Node 24:

```sh
npm install --save-dev --save-exact typescript@5.9.3 @types/node@24.10.1 undici-types@7.16.0
npm exec -- tsc --version
```

Use `.ts` or `.mts` with an ESM package. An example strict `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": [
      "ES2022"
    ],
    "types": [
      "node"
    ],
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": false,
    "exactOptionalPropertyTypes": true,
    "noUncheckedIndexedAccess": true,
    "verbatimModuleSyntax": true,
    "resolvePackageJsonExports": true
  }
}
```

Declarations themselves need neither Node nor DOM ambient types (`types: []` also passes in the core fixture); the examples below use Node globals. Use `import type` for types, never import a declaration-only subpath or a type-only error interface as a runtime class. Only the root `netblip` entry is exported. Named `speedtest`, `loadHistory`, `computeTrends` and the default object's three function references are identical.

## Fixed and adaptive measurements

See the [README fixed example](../README.md#typescript-v050) for typed named/default imports and partial results. Adaptive measurements use bounded duration and byte budgets. To explicitly disable quality even if inherited:

<!-- typed-example: adaptive -->
```ts
import { speedtest } from 'netblip'
import type { SpeedtestOptions } from 'netblip'

const options = {
	measurementMode: 'adaptive',
	adaptive: {
		durationMs: 1500,
		warmupDurationMs: 0,
		maxDownloadBytes: 2097152,
		maxUploadBytes: 2097152,
		maxUploadProbeBytes: 262144,
	},
	connectionQuality: { enabled: false },
	stages: ['download', 'upload'],
	saveHistory: false,
	onProgress: ({ stage, provider }) => console.log(stage, provider),
} satisfies SpeedtestOptions

const result = await speedtest(options)
console.log(result.provider, result.unit)
if (result.download !== undefined) console.log(result.download)
if (result.upload !== undefined) console.log(result.upload)
```

Result unit is Mbps for throughput; latency values are milliseconds. Omitted stages are absent, not zero. Actual provider may differ from the requested provider. `onProgress` is a synchronous notification before each selected stage; it is not awaited and may throw. Adaptive warmup consumes the same budgets; measured duration plus warmup must be below each selected throughput stage's hard timeout. See [README adaptive configuration](../README.md#adaptive-configuration) for ranges and endpoint caveats.

## Connection quality

See the [compile-checked quality example](./CONNECTION_QUALITY.md#typed-result-handling-v050). Quality is opt-in and requires adaptive mode. Its unit is ms, with independent nullable metrics and signed deltas; omitted phases and non-ok statuses are distinct. No extra latency stage is inserted. HTTP probe timing is not ICMP, packet loss, a universal bufferbloat grade, or proof of route/capacity. Only comparable earlier same-run idle and loaded observations yield a delta. See the full [quality guide](./CONNECTION_QUALITY.md).

## Cancellation and structured errors

Use native AbortController; the declarations describe its signal structurally without forcing Node/DOM dependencies. Catch values are unknown: check the error shape, code, stage and timeout payload before using them. Timeout, caller cancellation and adaptive no-sample errors are type-only interfaces (`NetblipTimeoutError`, `NetblipAbortError`, `NetblipNoSampleError`, union `NetblipMeasurementError`), not root-exported constructors. Invalid configuration, discovery/transport failures and callback errors may be other errors; do not swallow unrecognized errors. Example with an application deadline:

<!-- typed-example: cancellation -->
```ts
import { speedtest } from 'netblip'
import type { ErrorStage, SpeedtestOptions } from 'netblip'

function isErrorStage(value: unknown): value is ErrorStage {
	return value === 'provider' || value === 'latency' ||
		value === 'download' || value === 'upload'
}

function describeMeasurementError(error: unknown): string | undefined {
	if (!(error instanceof Error) || !('code' in error) ||
		!('stage' in error) || !isErrorStage(error.stage)) return undefined

	switch (error.code) {
		case 'NETBLIP_TIMEOUT':
			if ('timeoutMs' in error && typeof error.timeoutMs === 'number' &&
				Number.isFinite(error.timeoutMs) && error.timeoutMs > 0) {
				return error.stage + ' timed out after ' + error.timeoutMs + ' ms'
			}
			return undefined
		case 'NETBLIP_ABORTED':
			return error.stage + ' cancelled'
		case 'NETBLIP_NO_SAMPLE':
			if (error.stage === 'download' || error.stage === 'upload') {
				return error.stage + ' produced no positive sample'
			}
			return undefined
		default:
			return undefined
	}
}

const controller = new AbortController()
const timer = setTimeout(() => controller.abort(), 5000)
const options: SpeedtestOptions = {
	signal: controller.signal,
	providerTimeoutMs: 3000,
	latencyTimeoutMs: 3000,
	downloadTimeoutMs: 3000,
	uploadTimeoutMs: 3000,
	measurementMode: 'fixed',
	connectionQuality: { enabled: false },
	saveHistory: false,
}
try {
	const result = await speedtest(options)
	console.log(result.provider)
} catch (error: unknown) {
	const description = describeMeasurementError(error)
	if (description === undefined) throw error
	console.error(description)
} finally {
	clearTimeout(timer)
}
```

Planned adaptive stopping is not a hard timeout. Cancellation is cooperative at the transport level; non-cooperative transports may not stop immediately. Failed/cancelled or partial measurements never save partial history.

## History and trends

`loadHistory()` returns `Array<unknown>`: missing/unreadable/corrupt or non-array files return an empty array; array elements are not validated. The accepted typed history is a union of complete legacy/fixed, adaptive v1 and quality v2 records. No migration or automatic validation is provided. Pass an explicit path to `loadHistory(path)` when overriding historyFile in JSON/API; the helper otherwise uses environment/default path.

This conservative example accepts only complete fixed/legacy entries and deliberately summarizes that subset. It does not claim to validate adaptive or quality history, and does not preserve mixed-history latest-cohort selection. For mixed records, implement a complete caller-owned validator/schema for each supported methodology and quality shape, including effective settings, endpoints, counts, metric and status/delta invariants; consult the [contract](./TYPESCRIPT_CONTRACT.md). Do not use assertions to pretend raw data is validated. Malformed legacy records can throw or produce invalid results.

<!-- typed-example: history -->
```ts
import { loadHistory, computeTrends } from 'netblip'
import type { FixedHistoryEntry, HistoryEntry } from 'netblip'

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonnegativeNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

// Deliberately accepts only complete fixed/legacy JSON records.
function isFixedHistoryEntry(value: unknown): value is FixedHistoryEntry {
	if (!isRecord(value) || value.unit !== 'Mbps' ||
		(value.provider !== 'cloudflare' && value.provider !== 'fast') ||
		!isNonnegativeNumber(value.download) || !isNonnegativeNumber(value.upload) ||
		typeof value.timestamp !== 'string' || !Number.isFinite(Date.parse(value.timestamp)) ||
		Object.hasOwn(value, 'quality') ||
		(Object.hasOwn(value, '_uploadNote') && typeof value._uploadNote !== 'string')) return false

	if (Object.hasOwn(value, 'methodology') &&
		(!isRecord(value.methodology) || value.methodology.mode !== 'fixed')) return false

	const latency = value.latency
	return isRecord(latency) && isNonnegativeNumber(latency.avg) &&
		isNonnegativeNumber(latency.min) && isNonnegativeNumber(latency.max) &&
		isNonnegativeNumber(latency.jitter) &&
		latency.min <= latency.avg && latency.avg <= latency.max
}

const raw: Array<unknown> = loadHistory()
const fixedEntries: Array<HistoryEntry> = raw.filter(isFixedHistoryEntry)
// Intentionally summarize the fixed subset, not the latest mixed cohort.
const trends = computeTrends(fixedEntries)
if (trends !== null) console.log(trends.count, trends.download.avg)

// For a mixed history, supply your own validated complete v1/v2 records.
export function summarizeValidatedHistory(entries: ReadonlyArray<HistoryEntry>) {
	const summary = computeTrends(entries)
	if (summary === null) return null
	const phase = summary.quality?.download
	if (phase !== undefined && phase.p95Ms !== null) console.log(phase.p95Ms, 'ms')
	if (phase !== undefined && phase.latencyIncreaseMs !== null) {
		console.log(phase.deltaCount, phase.latencyIncreaseMs, 'ms')
	}
	return summary
}
```

Empty or non-comparable history can yield null. Quality aggregates are optional and have nullable equal-run means, counts and signed delta means; they are not pooled sample percentiles, run summaries or direction grades. Preserve chronology and validated records when using the latest-cohort semantics; filtering deliberately changes which entries are considered.

## Stable JSON configuration

The [example JSON](../netblip.config.example.json) contains only supported `NetblipConfig` keys and built-in defaults, including disabled quality and history. Copy it to `netblip.config.json` and change values as needed. Null endpoint URLs select discovered defaults; null history path selects the default/environment path. Never include credentials or signed URLs in committed examples.

Precedence: built-in defaults → one selected file → environment → explicit options/CLI. An explicit NETBLIP_CONFIG wins even if unreadable or malformed (warning and fallback to defaults plus overrides); otherwise look for the project file then ~/.netbliprc. Nested adaptive and quality settings merge per field. Quality fields validate even when overridden or disabled, unknown nested keys reject, adaptive numeric limits apply to effective values. Config types cannot enforce finite/integer numbers, ranges, URL validity, unique nonempty stages, complete-stage saving, quality/adaptive coupling or timeout relationships. Callbacks and signals belong only in SpeedtestOptions at runtime. Lowercase provider literals are the supported typed API.

## Documentation verification

Required CI extracts the marked TypeScript fences from README, this guide and the quality guide verbatim into clean installed-candidate consumers. It also checks the actual JSON example against NetblipConfig and the installed runtime config validator/defaults with isolated environment, without a network measurement. The five snippets plus generated JSON fixture are compiled with both pinned compilers, both host OSes, both Node typing pins and all three resolution modes (24 documentation check groups, 144 source-file compilations). These snippets are compile-only, not executed against live endpoints; the separately retained emitted ESM loopback tests verify runtime compatibility. Published v0.4.0 remains runtime-only in CI.
