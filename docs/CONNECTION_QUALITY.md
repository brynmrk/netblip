# Opt-in connection quality (development, v0.4.0)

Not part of the published v0.3.0 release. The candidate implementation is adaptive-only and opt-in; fixed remains the default.

```js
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
netblip --adaptive --connection-quality --quality-interval-ms 250
netblip --adaptive --connection-quality --only latency,download
netblip --no-connection-quality
```

| API / JSON field | Default | Range | CLI | Environment |
| --- | --- | --- | --- | --- |
| enabled | false | boolean | --connection-quality / --no-connection-quality | NETBLIP_QUALITY_ENABLED |
| sampleIntervalMs | 250 | 100–5000 | --quality-interval-ms | NETBLIP_QUALITY_INTERVAL_MS |
| probeTimeoutMs | 1000 | 100–5000 | --quality-probe-timeout-ms | NETBLIP_QUALITY_PROBE_TIMEOUT_MS |
| maxProbesPerStage | 32 | 1–64 | --quality-max-probes | NETBLIP_QUALITY_MAX_PROBES |

Merge per field: built-ins < selected JSON file < environment < runtime/CLI. Every supplied field must be valid, including when disabled or overridden. Booleans are exact true/false or env 1/0/true/false; integer strings must be decimal digits. Duplicate/conflicting quality flags reject. Numeric settings alone do not enable quality or select adaptive. Enabled with fixed rejects before discovery. Partial runs keep their supplied stage order, never insert idle, and cannot save history. Enabled runs snapshot the validated stage array before provider resolution; cancellation observed between a stage's settlement and the API continuation rejects rather than returning or saving a result.

Enabled results retain the existing throughput/latency fields and add quality version 1, unit ms, observer category and method, selected idle/download/upload summaries. Counts include attempted, successful, failed, discarded. At least three successes are required for metrics; otherwise they are null with insufficient, failed or unsupported status. Loaded phases report loadEndpoint, pathRelation, latencyIncreaseMs and deltaStatus. Deltas are signed differences of unrounded means only with comparable earlier same-run idle observations. The exact effective latency URL is shared by all probe stages and never exposed in quality output. See CONNECTION_QUALITY_CONTRACT.md for exact schema and bounds.

HTTP latency includes client/network/server timing, not ICMP, loss, link saturation or a universal bufferbloat score. Loaded upload observes local body handoff, not server receipt. Short writes or exhausted budgets can leave too few observations. Tail estimates are coarse. No subjective grades. Disabled runs keep legacy behavior and output.

Successful full enabled saves write methodology version 2 with sanitized effective quality settings, minimumSuccessfulSamples, probeMethod, probeEndpoint and pathRelations. Quality-enabled and disabled histories never share a cohort. Built-in Cloudflare quality cohorts require matching effective adaptive/quality settings, endpoint categories and probe method/path relations. Fast and custom endpoints are single-run cohorts; unknown/malformed methodology also isolates a record. Existing histories need no migration. Category agreement is not evidence of the same server or route.

`computeTrends(entries)` adds `quality` only for recognized v2 cohorts. Its `version`, `unit`, `probeEndpoint`, `probeMethod`, `idle`, `download`, and `upload` fields describe equal-run averages of the reported six metrics, not pooled probe percentiles. Each phase has `count` (valid ok runs); load phases also have `loadEndpoint`, `pathRelation`, `deltaCount` and `latencyIncreaseMs`. Zero valid runs/deltas produce null metrics. Invalid counts, missing fields, inconsistent endpoint metadata, nonfinite/negative metrics and invalid ordering exclude that phase entirely; a delta additionally requires two valid phases, ok delta status and agreement with the reported means within 0.02 ms (plus 1e-12 ms floating-point tolerance). Unknown quality metadata is not aggregated. API means are not rounded again; CLI displays up to two decimals and valid-run counts, normalizing a rounded signed zero. Quality-bearing cohorts also use bounded arithmetic for accompanying throughput and legacy latency trends; malformed watch history does not invalidate an otherwise successful run. No quality grades or direction indicators. History and watch summaries retain legacy throughput and idle trends; watch selects the comparable cohort before taking its last five runs, and keeps existing download-only alerts.
