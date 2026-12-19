# Connection quality measurement contract (v0.4.0)

Design for [#78](https://github.com/brynmrk/netblip/issues/78); implementation is gated on review and merge of this document. Baseline: v0.3.0 at main `9d2bb7f`. The following is the proposed normative contract for #79–87, not a description of currently shipped behavior. Changes to this contract require an explicit reviewed amendment before implementation.

## 1. Scope and terminology

Quality measures elapsed HTTP probe latency with and without this application's transfer activity, not ICMP RTT, one-way delay, loss, link capacity, or proof of saturation. “Loaded” means an eligible observed application transfer window, not proof that the access link is saturated. Report raw metrics and signed latency increases, not letter grades, packet loss estimates or universal bufferbloat classifications.

Fixed mode remains default; quality is opt-in and adaptive-only in this milestone. Quality-disabled runs must retain v0.3.0 public exports, result keys, configuration, progress order, network requests, timeout/error and history behavior. Do not alter provider discovery, fallback or throughput sizing/acknowledgement algorithms to manufacture samples. No parallel throughput stages or additional idle stage.

## 2. Configuration

API and JSON file use a nested `connectionQuality` plain object. Defaults and inclusive ranges:

| Field | Default | Validation | CLI | Environment |
| --- | --- | --- | --- | --- |
| enabled | false | boolean | --connection-quality / --no-connection-quality | NETBLIP_QUALITY_ENABLED |
| sampleIntervalMs | 250 | integer 100–5000 | --quality-interval-ms | NETBLIP_QUALITY_INTERVAL_MS |
| probeTimeoutMs | 1000 | integer 100–5000 | --quality-probe-timeout-ms | NETBLIP_QUALITY_PROBE_TIMEOUT_MS |
| maxProbesPerStage | 32 | integer 1–64 | --quality-max-probes | NETBLIP_QUALITY_MAX_PROBES |

Merge per field, built-ins < first selected file (NETBLIP_CONFIG, project, home, existing order) < environment < runtime options or explicit CLI flags. Reject non-plain objects, null, unknown nested keys, non-boolean enabled, non-finite/fractional/out-of-range numbers; validate supplied fields even when disabled. Boolean env only exact 0/1/true/false; numeric env/CLI nonempty decimal integer strings, no implicit truthiness. Reject duplicate new CLI options and conflicting enable/disable flags; absence must not override a lower layer. Quality settings alone do not enable quality or switch modes. Enabled + fixed rejects before provider discovery even for latency-only; explicit disable permits fixed. No implicit reordering or insertion of stages. Help/history/clear do not perform network requests. Existing rules (unique selected stages, full run required for saving/watch, adaptive duration + warmup below selected hard timeouts) remain. Invalid combinations fail before network work; CLI follows existing configuration error path.

For example, `speedtest({ measurementMode: 'adaptive', connectionQuality: { enabled: true, sampleIntervalMs: 250 } })` and `netblip --adaptive --connection-quality --quality-interval-ms 250` are equivalent in an otherwise default environment. The API still accepts the existing stage array in its supplied order, including latency-only, download-only and upload-only. No hidden idle probes for omitted latency. A latency stage occurring after a loaded stage cannot be its idle baseline; report loaded metrics but no delta for that stage. If latency stage is selected, use its existing request count and order (see section 4), not a second idle measurement.

## 3. Probe endpoint and protocol

Resolve provider URLs once, using the existing resolution/fallback and explicit override rules. Use the exact effective latency URL for idle and both loaded phases for the entire run. Do not construct a URL from a load endpoint, perform discovery again, refresh tokens, alter signed query/path strings or retry redirects. For quality-enabled probes only, use redirect:error, cache:no-store and the existing Fetch HTTP implementation with AbortSignal. HEAD for non-CDN hosts requires 2xx and no consumed body (cancel an unexpected body). For nflxvideo.net and its subdomains, GET with Range: bytes=0-0, Accept-Encoding: identity; require 206, exact Content-Range bytes 0-0/positive total, Content-Length absent or 1, identity/absent encoding, exactly one byte and EOF before deadline. Reject ignored ranges, redirects, partial/oversized bodies and malformed metadata; cancel/release on all failures including pre-reader rejection. Do not buffer entire bodies or follow redirects. Quality-disabled latency retains legacy behavior, including any legacy redirect behavior.

Use the same method and target for every quality sample within a run. Connection reuse is allowed via the Node Fetch pool; do not force new connections or assume reuse. Timing includes DNS/TCP/TLS when required, client scheduling, connection-pool waiting and server processing; range timing includes complete validated byte and EOF. HEAD completes at validated response headers (unexpected body disposal is cleanup). No persistent global dispatcher changes. This measures the observer path, which may differ from the load path: Fast upload normally loads Cloudflare while latency probes Netflix; label the mismatch, do not claim Cloudflare upload-server latency. A custom URL is used exactly as provided; custom endpoints are not assumed comparable across runs.

Return non-secret endpoint categories `probeEndpoint` = cloudflare|fast|custom, `loadEndpoint` = cloudflare|fast|custom for each selected load stage, based on resolved actual provider and overrides (built-in upload Cloudflare); include `pathRelation` = same-provider|different-provider|custom-or-unknown. The same-provider label is a category, not proof of identical server or route. Never expose raw URLs, hostname, signed query, credentials or token in quality result/history/CLI errors. Within one run a delta is comparable as latency change at the same probe endpoint/method before and during the indicated load even when load provider differs; label that relationship and do not imply same-server measurement. No switching endpoint mid-run.

## 4. Idle samples and resource budgets

When enabled and latency selected, collect the existing `latencySamples` attempts (1–100), sequentially and without extra sleeps, under its existing whole-stage deadline. Each attempt also has the configured probeTimeoutMs, clipped to remaining stage deadline; per-probe timeout is an ordinary failed attempt, caller abort or hard latency deadline is a stage error. If all idle attempts fail, preserve the legacy all-probes-failed rejection. Calculate existing top-level latency avg/min/max/jitter from successful raw samples with existing rounding (including when fewer than 3). Quality idle summary uses those same raw observations; no additional requests. New strict quality probe rules may change enabled-only latency observations; document that distinction.

For each selected measured download/upload phase independently: at most maxProbesPerStage dispatches, at most one quality latency probe outstanding across the entire run (including cancellation cleanup), at most one timer for scheduling and one deadline per active probe. No catch-up bursts or retries. A failed or discarded dispatch consumes a slot; no request issued merely because a throughput stage was selected. Cap applies across all active intervals of that phase and never resets on a new load request. At most 100 idle + 2*64 loaded dispatches = 228 quality/idle HTTP requests per full run (maximum 128 additional loaded requests; defaults 64 additional). No request body. HEAD accepts zero response application bytes; a successful range probe accepts exactly one. Across full run at most 228 accepted probe body bytes and 128 additional, independent of throughput application payload caps. Reject on excess at first offending read, cancel transport, do not count probe bytes toward measured goodput or throughput budgets. This is an application accepted-byte cap, not a wire or allocation cap: headers, DNS/TLS, buffering and unsolicited/error bytes may exceed it before cancellation. Provider discovery remains separately governed by existing limits. No unbounded response buffering.

## 5. Loaded sampling windows

Use an injected monotonic clock (production performance.now); retain fractional elapsed times internally. Throughput stages run sequentially as before. Define measured-phase start/deadline using the existing adaptive lifecycle, after warmup cancellation/cleanup; never probe during warmup. Stage hard deadline is unchanged (stageStart + existing timeout); planned end is min(measured-phase deadline, hard deadline, actual early stage termination). Do not wait for a load window or prolong load to collect samples.

Eligible intervals are half-open [open, close), identified by per-transfer lifecycle IDs; each loaded sample must be dispatched and successfully complete strictly before close of the **same** interval, and before planned/hard end and probe deadline. At equal timestamp, closure/deadline wins even if completion callback runs first; use monotonic checks and invalidate any tied sample at close. A probe completing exactly at its dispatch timestamp is permitted (0 ms raw sample) if all other checks hold. A successful sample already completed before close remains eligible even if throughput later fails; if the overall run fails no result/history is returned.

- Download: open after accepting the first positive measured body chunk from a validated 200 identity response, provided the byte budget has not already been exhausted. Keep open while that same response body is being consumed, including gaps between chunks or a pending read after progress; close on EOF, cancellation, read error, budget cap, phase/stage deadline or termination. No probes during DNS/headers before first accepted payload, between requests, or after final cap. A stall after positive progress may be eligible, but is not proof of continuous transfer.
- Upload: native transport must expose request-body lifecycle. Open when a nonempty measured request body has been submitted for writing and the socket is ready (connected for HTTP, TLS established for HTTPS; either event order allowed), but only while local request body completion (`finish`) has not occurred. Close at earliest local finish, early response, request error/abort/close or phase/stage deadline. Exclude payload allocation, connection setup before ready, post-finish response/acknowledgement wait, between-request gaps and warmup. If body is handed off too quickly or finishes before readiness, no interval. This is local write activity (OS handoff, not proof remote receipt or wire saturation). Do not slow writes, add padding or change native acknowledgement semantics to obtain a sample. If transport cannot expose required boundaries, report unsupported rather than inferring activity from response latency. Deterministic injected transports must expose equivalent lifecycle events.

At first eligible opening dispatch immediately if no outstanding probe and slots remain. Across that phase, next dispatch is no earlier than last dispatch + sampleIntervalMs; if previous attempt is still outstanding, wait for settlement and next eligible opportunity (no overlap). At a new interval use max(open time, last dispatch + interval) if still eligible. If timer fires in a gap, do not dispatch; re-evaluate on opening. Use actual dispatch timestamps, never replay missed ticks. Probe deadline = min(dispatch + probeTimeoutMs, phase planned deadline, hard deadline); additionally cancel at interval close. A boundary cancellation is discarded rather than a network failure. Finalized outcomes are immutable; late results cannot enter another interval or phase. Do not await probe completion to hold a throughput window open.

## 6. Cancellation and outcome precedence

Probe controller is a child of run/stage lifecycle, not the throughput controller. Probe failure/timeout never cancels throughput. Stage failure, caller abort or hard deadline cancels probe, stops scheduler and disposes late responses; existing primary errors win (caller abort first when observable, then hard deadline, then existing stage error/no sample). Preserve NETBLIP_ABORTED, NETBLIP_TIMEOUT, NETBLIP_NO_SAMPLE and stage attribution; no new fatal error for ordinary loaded probe failure. Do not convert parent abort to an ordinary quality failure. Cancel promptly, detach listeners, clear timers, release reader locks after pending read settles, observe all rejections, and destroy owned native handles; pooled idle connections may be retained by Fetch. No waiting for uncooperative network promises beyond stage deadline. Race caller settlement against cancellation; observe late settlement and dispose exactly once. Keep a run-wide outstanding guard until underlying operation and owned cleanup settle; suppress future probe dispatch if a cancelled operation has not drained, including across phase boundaries. If selected latency cannot obtain its legacy required positive-count sample because a prior operation has not drained, preserve all-failed idle rejection (do not launch overlapping work). A noncooperative injected transport cannot be forced to settle; do not retain library timers/listeners or allow late mutations. Native transport cleanup must be empirically verified. No additional progress events; existing stage/provider notifications only.

## 7. Result contract

Top-level unit, provider, latency, download, upload and _uploadNote remain unchanged. Only enabled runs add `quality` object, even for partial runs. No new named/default exports. Example shape (illustrative):

```json
{
  "quality": {
    "version": 1,
    "unit": "ms",
    "probeEndpoint": "cloudflare",
    "probeMethod": "head",
    "idle": {
      "status": "ok", "attempted": 5, "successful": 5, "failed": 0, "discarded": 0,
      "avgMs": 12, "minMs": 10, "maxMs": 14, "p50Ms": 12, "p95Ms": 14, "jitterMs": 1.2
    },
    "download": {
      "status": "ok", "attempted": 3, "successful": 3, "failed": 0, "discarded": 0,
      "avgMs": 38, "minMs": 30, "maxMs": 46, "p50Ms": 38, "p95Ms": 46, "jitterMs": 5.33,
      "loadEndpoint": "cloudflare", "pathRelation": "same-provider",
      "latencyIncreaseMs": 26, "deltaStatus": "ok"
    },
    "upload": {
      "status": "insufficient", "attempted": 1, "successful": 0, "failed": 0, "discarded": 1,
      "avgMs": null, "minMs": null, "maxMs": null, "p50Ms": null, "p95Ms": null, "jitterMs": null,
      "loadEndpoint": "cloudflare", "pathRelation": "same-provider",
      "latencyIncreaseMs": null, "deltaStatus": "insufficient-loaded"
    }
  }
}
```

Omit idle/download/upload subobjects for unselected stages (no null placeholder or hidden measurements). Counts are nonnegative integers; attempted = successful + failed + discarded on return. Successful = validated completion inside eligible window (idle: before probe/stage deadline); failed = HTTP/validation/transport/per-probe timeout inside window; discarded = dispatched but invalidated by stage/interval closure before terminal outcome. A closure/deadline tie is discarded for loaded samples; a probe deadline strictly earlier than closure is failed. Idle hard deadline rejects the run. No raw sample arrays exposed or persisted.

Status for selected phase: `unsupported` when required lifecycle cannot be observed (zero attempts; metrics null); `failed` when attempted > 0 and all are failed; `insufficient` otherwise if successful < 3 (including no active window or all discarded); `ok` when successful >= 3. All six summary fields (avg/min/max/p50/p95/jitter) are null unless ok. Counts always shown. Idle all-failed still rejects as noted above. No fallback to zero or throughput-derived latency.

Compute from sorted finite nonnegative unrounded millisecond samples: arithmetic mean; min/max; nearest-rank percentile x[ceil(p*n)-1] for p=0.50 or 0.95; jitter = mean absolute deviation from arithmetic mean (not RFC packet-delay variation or successive differences). Report rounded to 2 decimal places; normalize -0 to 0. With few observations p95 may equal maximum; expose counts and explicitly warn tail estimates are coarse. Do not round inputs or aggregate before subtraction. Legacy latency fields remain integer-rounded using their existing algorithm.

For each selected loaded phase, delta = unrounded loaded mean minus unrounded mean of the same-run idle phase, rounded once to 2 decimals; signed (negative valid), not clamped. Require both statuses ok, identical effective probe URL/method and idle phase completed before loaded stage begins. Otherwise latencyIncreaseMs null with deltaStatus: `no-idle` if omitted, `idle-after-load` if later, `insufficient-idle` if earlier but not ok, `insufficient-loaded` if loaded not ok, `incomparable` if endpoint/method identity cannot be established; priority in that order, else ok. Same-run cross-provider load is allowed with explicit pathRelation as above; no delta against another run or endpoint. No quality score, no packet loss inference. CLI displays counts, status/unavailable and endpoint relation; no additional stage progress event or change to default output.

## 8. History and watch (#85)

Quality-disabled records retain existing formats (fixed legacy and adaptive methodology version 1). Enabled successful full runs save result quality plus methodology mode adaptive, version 2, existing effective adaptive settings, latencySamples, provider and endpoint categories, and `connectionQuality` metadata: contract version 1, enabled true, effective interval/probe timeout/max probes, minimum successful count 3, probe method and endpoint category/path relations. No raw URLs/hostnames, signed URLs, credentials, raw samples or errors. No failed/cancelled/partial history writes. Old records remain readable; no migration, no treating missing quality as zeros.

Cohort keys include mode/version, all existing adaptive settings, provider/endpoint categories, latencySamples, quality contract and effective quality settings, probe method and path relations. Separate enabled vs disabled and unknown/malformed methodology; custom endpoints and Fast CDN-selected quality runs are single-run cohorts (do not persist secret identity or assume changing CDN targets comparable). Built-in Cloudflare category comparisons are method/settings-compatible, not guaranteed identical routes. Malformed or unknown version metadata isolates record; invalid metric values excluded from quality aggregation, never silently coerce. Legacy cohort selection and computeTrends output shape for quality-disabled cohorts unchanged. For valid quality-enabled cohorts add a quality summary with per-phase count of ok runs and per-field arithmetic mean of reported valid per-run summaries (not pooled probe percentiles), per-delta valid count and mean of valid signed deltas; no values when count zero (null). Use equal run weighting, not sample-count weighting; no grade or direction classification in v1. Watch takes last five comparable runs after cohort selection, reports excluded count and valid metric counts, preserves existing download alert behavior, non-overlap and cancellation. No new quality threshold alerts.

## 9. Worked edge cases

- 5 idle observations [10,11,12,13,14] give mean 12, p50 12, p95 14, MAD 1.2. Loaded [30,38,46] gives mean 38, p50 38, p95 46, MAD 5.33, delta +26 ms. Loaded [5,6,7] gives mean 6, delta -6 ms. All values rounded after calculation.
- Interval [100,350), dispatch 100 and success 120 counts; a dispatch 350 is forbidden; a completion at 350 is discarded even if response callback runs first. If next interval opens at 400 and last dispatch was 100, next eligible dispatch is 400 (250 interval). If a probe from prior interval is still draining, suppress until settled; no burst.
- With 250 ms interval, window [100,700), probe 100 finishes 430: next dispatch no earlier than 430 and only if active. No catch-up for 350. If slot max is 1, no further dispatch regardless of intervals.
- A first download chunk consumes the entire budget: no eligible interval, attempted 0, insufficient. A tiny upload finishing locally before a probe can complete gives discarded or zero attempts, not 0 ms loaded latency. Slow response after finish is not upload load. Warmup exhausts throughput budget: preserve existing no-sample error, no fabricated loaded metric.
- Fast upload uses Cloudflare; probe still Netflix, pathRelation different-provider; a valid delta describes Netflix probe latency under Cloudflare upload. Custom endpoint is custom-or-unknown and history isolated.
- Stages [download,latency] return download summary and idle summary if successful, delta null/idle-after-load; stages [upload] never insert idle and delta null/no-idle. Latency-only produces idle only.
- A failed loaded probe does not stop goodput; if throughput itself fails or is cancelled, no result/history. Caller abort at a boundary wins the existing stage error. Probe completion at its own earlier timeout fails, even if callback order differs.

## 10. Implementation and acceptance matrix

| Issue | Required test coverage |
| --- | --- |
| #79 | Injected monotonic clock, per-request lifecycle, independent scripts for body/read/finish/ack/probe, deterministic ties, attempt/byte accounting, late responses and assertClean; no global mocks or public network |
| #80 | Legacy latency parity (HEAD/range, rounded stats, failure/redirect behavior), strict enabled validation and body cleanup, per-probe/parent deadlines, uncooperative transport race, no new exports |
| #81 | Download first-positive-chunk/EOF/cap and stalled read, warmup/gaps, exact tie invalidation, max probes, no post-window dispatch, disabled request/output parity |
| #82 | Native socket readiness and local finish (HTTP and HTTPS), backpressure, early response, post-finish wait, abort/close; no change to attempted/acknowledged accounting, tiny/fast upload insufficient |
| #83 | Exact percentile/MAD arrays, ties/zero/negative delta, fractional rounding, all failed/discarded/insufficient, endpoint identity and stage order, count invariants |
| #84 | Validation of all layers, disabled/invalid combinations, CLI/API/help and partial stages, no added progress events; candidate quality-enabled packed smoke plus unchanged fixed/adaptive |
| #85 | Mixed old/new histories, isolated custom/Fast cohorts, malformed/unknown versions, valid-count per-run aggregates, watch rolling window and cancellation |
| #86 | Bounded opt-in live Cloudflare, Fast and fallback, residential/datacenter evidence, native socket/timer/reader cleanup and empirical memory, full cross-platform matrix |
| #87 | Reconcile docs/config/API/history/CLI and release gates with evidence and caveats; no version bump |

Preserve all existing regression gates: native node:test, zero external runtime/development dependencies, Ubuntu Node 18/22/24 and Windows 18/24, package/license, both audits, both Windows timeout-tree checks, watch smoke and pinned published v0.3.0 fixed/adaptive consumers. Baseline acceptance was 1060 tests, 10 installs, 20 CLI + 20 API measurements, 10 help, 5 watch and 2 Windows regressions; add tests without replacing these. Deterministic tests must not rely on wall-clock throughput; loopback validates behavior, not internet speed or accuracy. No implementation, version bump, tag or publication in #78.
