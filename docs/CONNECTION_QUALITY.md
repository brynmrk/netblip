# Opt-in connection quality (v0.4.0+)

Available in published v0.4.0 or later. The feature is adaptive-only and opt-in; fixed remains the default. Use the installed package or substitute source-checkout commands when developing.

```js
import { speedtest } from 'netblip'

const result = await speedtest({
	measurementMode: 'adaptive',
	connectionQuality: {
		enabled: true,
		sampleIntervalMs: 250,
		probeTimeoutMs: 1000,
		maxProbesPerStage: 32,
	},
})
```

```sh
npx netblip@0.4.0 --adaptive --connection-quality --quality-interval-ms 250
npx netblip@0.4.0 --adaptive --connection-quality --only latency,download
npx netblip@0.4.0 --measurement-mode fixed --no-connection-quality
npx netblip@0.4.0 --adaptive --connection-quality --save
npx netblip@0.4.0 --history
npx netblip@0.4.0 --adaptive --connection-quality --watch 60 --alert-below 10
```

| API / JSON field | Default | Range | CLI | Environment |
| --- | --- | --- | --- | --- |
| enabled | false | boolean | --connection-quality / --no-connection-quality | NETBLIP_QUALITY_ENABLED |
| sampleIntervalMs | 250 | 100–5000 | --quality-interval-ms | NETBLIP_QUALITY_INTERVAL_MS |
| probeTimeoutMs | 1000 | 100–5000 | --quality-probe-timeout-ms | NETBLIP_QUALITY_PROBE_TIMEOUT_MS |
| maxProbesPerStage | 32 | 1–64 | --quality-max-probes | NETBLIP_QUALITY_MAX_PROBES |

Merge per field: built-ins < selected JSON file < environment < runtime/CLI. Every supplied field must be valid, including when disabled or overridden. Booleans are exact true/false or env 1/0/true/false; integer strings must be decimal digits. Duplicate/conflicting quality flags reject. Numeric settings alone do not enable quality or select adaptive. Enabled with fixed rejects before discovery. Partial runs keep their supplied stage order, never insert idle, and cannot save history. Enabled runs snapshot the validated stage array before provider resolution; cancellation observed between a stage's settlement and the API continuation rejects rather than returning or saving a result.

Enabled results retain the existing throughput/latency fields and add quality version 1, unit ms, observer category and method, selected idle/download/upload summaries. Counts include attempted, successful, failed, discarded. At least three successes are required for metrics; otherwise they are null with insufficient, failed or unsupported status. Loaded phases report loadEndpoint, pathRelation, latencyIncreaseMs and deltaStatus. Deltas are signed differences of unrounded means only with comparable earlier same-run idle observations. The exact effective latency URL is shared by all probe stages and never exposed in quality output. See [the approved contract](./CONNECTION_QUALITY_CONTRACT.md) for exact schema and bounds.

## Typed result handling (v0.5.0)

Published v0.4.0 has the same JavaScript quality API but ships no declarations. For v0.5.0, follow [local packed installation and TypeScript setup](./TYPESCRIPT_USAGE.md) until registry publication is independently verified. The typed result has optional quality and selected-phase properties; `status: 'ok'` narrows the six metrics to numbers, while `deltaStatus: 'ok'` independently narrows the signed delta. Missing phase means not returned; non-ok metrics are null, not zero.

<!-- typed-example: quality -->
```ts
import { speedtest } from 'netblip'
import type { SpeedtestOptions } from 'netblip'

const options = {
	measurementMode: 'adaptive',
	adaptive: {
		durationMs: 1500,
		maxDownloadBytes: 2097152,
		maxUploadBytes: 2097152,
		maxUploadProbeBytes: 262144,
	},
	stages: ['latency', 'download', 'upload'],
	latencySamples: 5,
	connectionQuality: { enabled: true, maxProbesPerStage: 8 },
	saveHistory: false,
} satisfies SpeedtestOptions

const result = await speedtest(options)
const loaded = result.quality?.download
if (loaded?.status === 'ok') {
	console.log('Download-loaded p95 (ms)', loaded.p95Ms)
}
if (loaded?.deltaStatus === 'ok') {
	console.log('Signed increase (ms)', loaded.latencyIncreaseMs)
} else if (loaded !== undefined) {
	console.log('Delta unavailable:', loaded.deltaStatus)
}
```

The idle phase can be ok or insufficient; all-failed idle rejects. Loaded phases can be ok, insufficient, failed or unsupported. Do not infer a comparable path from a provider label or a non-null delta alone. See the measurement caveats below. For saved records, validate raw history before computing trends; the optional quality aggregate has nullable means and counts, not per-run status/deltaStatus fields.

## Reading a result

HTTP elapsed probe latency includes client scheduling, connection pool waiting, DNS/TCP/TLS as needed and server timing. HEAD accepts 2xx headers; Netflix CDN range GET requires strict 206 metadata, one identity byte and EOF. The same effective latency URL and method are used for all selected phases; signed URL identity is never exposed in the result. No retries or redirects in quality probes. Fast upload uses Cloudflare unless overridden, so a Netflix observer during Cloudflare load is marked different-provider. Same-provider is a category, not a guarantee of the same server/route; a custom path is custom-or-unknown. HTTP latency is not ICMP, packet loss, one-way delay, link saturation or a universal bufferbloat score.

Each selected phase includes six metrics (all milliseconds): avgMs, minMs, maxMs, p50Ms, p95Ms, jitterMs. For sorted samples p50/p95 select rank ceil(0.50n)/ceil(0.95n), indexed from one. Jitter is mean absolute deviation from the arithmetic mean. Example idle samples 10, 11, 12, 13, 14 give mean 12, p50 12, p95 14, jitter 1.2. Loaded samples 30, 38, 46 give mean 38, p50 38, p95 46, jitter 5.33 and delta +26 ms. Means are subtracted before rounding; negative deltas are allowed and do not imply improved capacity.

Phase status precedence: unsupported when loaded lifecycle capability is absent/lost (even with zero attempts), failed for a nonempty all-failed phase, insufficient otherwise with fewer than three successes, and ok with at least three successes. Non-ok phase metrics are all null, not zero. Counts satisfy attempted = successful + failed + discarded. Cancellation/closure can discard a dispatched probe. A supported loaded phase with zero attempts is insufficient. An idle stage with no successful samples rejects instead of returning a result. Loaded probe failures do not themselves reject successful throughput.

Loaded phases additionally have loadEndpoint, pathRelation, latencyIncreaseMs and deltaStatus. Delta status is ok only when the earlier same-run idle and loaded observations qualify and exact observer identity/method match; otherwise no-idle, idle-after-load, insufficient-idle, insufficient-loaded or incomparable, with a null delta. Selected-stage order is respected; download-only never inserts idle. No grade or quality trend direction.

## Sampling and overhead

Download starts an eligible interval only after positive accepted payload progress within a measured request; it closes at EOF, cap, error, cancellation or deadline. Upload uses native submitted-body and connected/TLS-ready lifecycle until local finish/termination; excludes connection setup, warmup, between-request gaps and post-finish acknowledgement wait. Local finish is not confirmed remote receipt. Both dispatch and terminal outcome must be within the same eligible half-open interval; a close/deadline tie discards the observation. A short load may yield no samples without a throughput error. No padding a load to collect probes.

At most one outstanding probe for the entire invocation including drain; no catch-up bursts. Independent speedtest calls are not serialized by this per-invocation guard. The effective per-request upload cap is min(maxUploadProbeBytes, maxUploadBytes), and the saved methodology records the effective cap. Up to latencySamples idle attempts (100 maximum) and maxProbesPerStage per selected load stage (32 default, 64 maximum): at most 228 full-run dispatches, including up to 128 additional loaded probes (64 default). No request payload, HEAD accepts zero bytes, successful range accepts one byte; these application accepted-byte limits do not cap DNS/TLS/headers/buffering or rejected traffic. Probe bytes are not throughput goodput. Probe timeout is clipped by the stage deadline; no extension of measured duration or hard timeout. The enabled idle summary shares the existing idle observations, so no duplicate idle pass. Disabled runs keep legacy behavior and output.

## History and watch

Successful full enabled saves write methodology version 2 with sanitized effective quality settings, minimumSuccessfulSamples, probeMethod, probeEndpoint and pathRelations. Quality-enabled and disabled histories never share a cohort. Built-in Cloudflare quality cohorts require matching effective adaptive/quality settings, endpoint categories and probe method/path relations. Fast and custom endpoints are single-run cohorts; unknown/malformed methodology also isolates a record. Existing histories need no migration. Category agreement is not evidence of the same server or route.

`computeTrends(entries)` adds `quality` only for recognized v2 cohorts. Its `version`, `unit`, `probeEndpoint`, `probeMethod`, `idle`, `download`, and `upload` fields describe equal-run averages of the reported six metrics, not pooled probe percentiles. Each phase has `count` (valid ok runs); load phases also have `loadEndpoint`, `pathRelation`, `deltaCount` and `latencyIncreaseMs`. Zero valid runs/deltas produce null metrics. Invalid counts, missing fields, inconsistent endpoint metadata, nonfinite/negative metrics and invalid ordering exclude that phase entirely; a delta additionally requires two valid phases, ok delta status and agreement with the reported means within 0.02 ms (plus 1e-12 ms floating-point tolerance). Unknown quality metadata is not aggregated. API means are not rounded again; CLI displays up to two decimals and valid-run counts, normalizing a rounded signed zero. Quality-bearing cohorts also use bounded arithmetic for accompanying throughput and legacy latency trends; malformed watch history does not invalidate an otherwise successful run. No quality grades or direction indicators. History and watch summaries retain legacy throughput and idle trends; watch selects the comparable cohort before taking its last five runs, and keeps existing download-only alerts.

For watch mode, use full stages and explicit budgets appropriate for the network. All existing download-only alerts and sequential scheduling remain. Failed/cancelled/partial measurements never save a partial result. `--history` / `--trends` read the latest cohort without making measurement requests; current quality flags do not reinterpret stored methodology. CLI configuration is still validated before help/history/clear; resolve invalid inherited settings (for example, explicitly disable quality when fixed is selected). Complete quality-bearing rows with unrecognized metadata may retain a singleton legacy throughput/latency summary without a quality aggregate; incomplete quality-bearing measurements produce no comparable trend summary. For programmatic reads pass the explicit historyFile path to loadHistory(path) when configured via JSON/API. Old readers do not understand quality v2 aggregates; back up history before switching versions if you need quality-aware trends. Legacy and v1 entries need no migration. See [live/resource evidence](./QUALITY_LIVE_VALIDATION.md) and [release readiness](./QUALITY_RELEASE_READINESS.md) for validated environments and limitations.
