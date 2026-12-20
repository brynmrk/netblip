# netblip 🧩

> A lightweight Node.js CLI and library for measuring internet download speed, upload speed, and HTTP latency.

**Roadmap & release milestones:** [ROADMAP.md](./ROADMAP.md) · [Changelog](./CHANGELOG.md) · [v0.3.0 release notes](./RELEASE_NOTES_v0.3.0.md) · [v0.4.0 release notes](https://github.com/brynmrk/netblip/blob/main/RELEASE_NOTES_v0.4.0.md) · [v0.5.0 release notes](https://github.com/brynmrk/netblip/blob/main/RELEASE_NOTES_v0.5.0.md).

**Zero runtime dependencies.** v0.5.0 also has zero root development dependencies; pinned compiler tooling lives in isolated test fixtures. No API key or account is required for the built-in measurement providers. NetBlip makes requests to those providers; they can observe normal request information such as your IP address. NetBlip does not include a separate analytics/telemetry service.

**Version guide:** [v0.4.0](https://www.npmjs.com/package/netblip/v/0.4.0) is published and supports opt-in adaptive connection quality, but does not include first-party TypeScript declarations. v0.5.0 introduces first-party TypeScript declarations and stable configuration examples without changing the JavaScript engine. This versioned candidate awaits separate merge and publication approval; the last independently verified registry release is v0.4.0. [v0.3.0](https://www.npmjs.com/package/netblip/v/0.3.0) supports adaptive measurements without quality; v0.2.3 supports fixed measurements only.

**Connection quality:** [Opt-in connection quality](https://github.com/brynmrk/netblip/blob/main/docs/CONNECTION_QUALITY.md) documents the adaptive HTTP latency summaries and CLI/API settings. v0.4.0 is published and independently verified; see [release-readiness evidence](https://github.com/brynmrk/netblip/blob/main/docs/QUALITY_RELEASE_READINESS.md) and [publication acceptance](https://github.com/brynmrk/netblip/pull/101#issuecomment-7881173707).

## Install

```bash
npm install netblip
```

Run without installing globally:

```bash
npx netblip
```

The automated test suite runs on **Node.js 18, 22, and 24**. NetBlip uses Node's built-in `node:crypto` module for upload probe payloads, so it does not require the global `crypto` binding.

## CLI

```bash
npx netblip                           # Run a complete test
npx netblip --provider fast           # Netflix CDN for download/latency
npx netblip --provider cloudflare     # Cloudflare (default)
npx netblip --only latency            # Measure only latency
npx netblip --only download           # Measure only download
npx netblip --only upload             # Measure only upload
npx netblip --only latency,download   # Measure two selected stages
npx netblip --save                    # Save the result
npx netblip --history                 # View stored results and trends
npx netblip --clear                   # Clear stored results
npx netblip --watch                   # Test every 60 seconds
npx netblip --watch 30                # Test every 30 seconds (minimum 10)
npx netblip --watch --alert-below 10  # Alert if download is below 10 Mbps
npx netblip --help
```

Sample output (illustrative, not a benchmark):

```text
  netblip — internet speed test  [Cloudflare]

  📥 Download : 94.2 Mbps
  📤 Upload   : 23.1 Mbps
  🏓 Latency  : 12ms  (min 9ms / max 18ms / jitter 2ms)
```

The **latency measurement is an HTTP request round-trip time**, not an ICMP ping. Results depend on the selected CDN, connection conditions, protocol overhead, and server behavior. Fixed mode (the default) uses one throughput request per stage. Adaptive mode uses sequential bounded probes, not parallel streams. Neither is a link-capacity benchmark.

### Adaptive CLI

Run the published version as shown below. From a development checkout, replace `npx netblip@0.4.0` with `node bin/cli.js`.

```bash
npx netblip@0.4.0 --adaptive --duration-ms 5000 --warmup-duration-ms 1000
npx netblip@0.4.0 --adaptive --only download --max-download-bytes 1048576
npx netblip@0.4.0 --measurement-mode fixed
```

See [adaptive configuration](#adaptive-configuration) for all limits.

### Connection quality CLI

Use the published v0.4.0 executable (from a source checkout, substitute `node bin/cli.js`):

```bash
npx netblip@0.4.0 --adaptive --connection-quality --duration-ms 1500 --max-download-bytes 2097152 --max-upload-bytes 2097152
npx netblip@0.4.0 --adaptive --connection-quality --only latency,download
npx netblip@0.4.0 --measurement-mode fixed --no-connection-quality
npx netblip@0.4.0 --adaptive --connection-quality --save
npx netblip@0.4.0 --history
npx netblip@0.4.0 --adaptive --connection-quality --watch 60 --alert-below 10
```

Quality is disabled by default and requires adaptive mode when enabled. The last command saves complete measurements and retains the download-only alert; it does not introduce a quality threshold. Use the smaller budgets in the first command for metered links and adjust watch frequency. Quality output reports idle and selected load-phase HTTP latency, successful/attempted/failed/discarded counts, and a signed latency increase or an explicit reason it is unavailable. No letter grade or packet-loss estimate. See [quality configuration and results](#connection-quality-configuration).

### Providers

| Provider | Download | Upload | Latency | Notes |
| --- | --- | --- | --- | --- |
| Cloudflare (default) | Cloudflare | Cloudflare | Cloudflare | Uses `speed.cloudflare.com` endpoints |
| `fast` | Netflix CDN | **Cloudflare** | Netflix CDN | Fast.com CDN discovery depends on a token extracted from Fast.com's app; failures may trigger a full Cloudflare fallback |

When Fast.com is selected, **download and upload may be measured against different networks**. The API reports the resolved provider and the CLI banner identifies the requested provider. The API result and CLI include an informational upload note when applicable. Custom endpoint overrides win after discovery, so the resolved provider label does not establish the owner of an overridden endpoint. When the Fast.com API explicitly rejects a token (HTTP 401/403), NetBlip refreshes it once before falling back to Cloudflare; see [issue #9](https://github.com/brynmrk/netblip/issues/9).

## Programmatic API

```js
import { speedtest } from 'netblip'

const result = await speedtest({
  provider: 'cloudflare',
  latencySamples: 5,
  uploadSizeMB: 10,
  onProgress: ({ stage, provider }) => console.log(stage, provider)
})

console.log(result)
// {
//   download: 94.2,
//   upload: 23.1,
//   latency: { avg: 12, min: 9, max: 18, jitter: 2 },
//   unit: 'Mbps',
//   provider: 'cloudflare'
// }
```

Numbers are examples. `download` and `upload` are in Mbps; latency values are in milliseconds. Use the `stages` option to select individual measurements; `saveHistory` is a configuration option, not an exported function.

### TypeScript (v0.5.0)

Published v0.4.0 remains JavaScript-only as shipped. For the typed v0.5.0 candidate, install a local `netblip-0.5.0.tgz` made with `npm pack --ignore-scripts`. After v0.5.0 is published and verified, `npm install netblip@0.5.0` installs the typed package from the registry. Do not assume unversioned npm installation already includes types. Use native ESM, a consumer with `"type": "module"`, and type-only imports for interfaces and aliases. See the [typed library guide](https://github.com/brynmrk/netblip/blob/main/docs/TYPESCRIPT_USAGE.md) for local tarball installation, strict tsconfig settings, validated compiler versions, cancellation, history and quality examples.

<!-- typed-example: fixed -->
```ts
import netblip, { speedtest } from 'netblip'
import type { SpeedtestOptions, SpeedtestResult } from 'netblip'

const options = {
	provider: 'cloudflare',
	measurementMode: 'fixed',
	connectionQuality: { enabled: false },
	stages: ['latency', 'download'],
	saveHistory: false,
} satisfies SpeedtestOptions

const result: SpeedtestResult = await netblip.speedtest(options)
console.log(netblip.speedtest === speedtest) // true
if (result.download !== undefined) console.log(result.download, 'Mbps')
if (result.latency !== undefined) console.log(result.latency.avg, 'ms')
// result.upload is omitted when upload is not selected.
```

Types conservatively model optional metrics because file/environment settings and selected stages can change the result. Even when all stages are requested, narrow fields before use. The compiler cannot validate numeric ranges, endpoint URLs or effective merged configuration. No new runtime exports, CommonJS build or browser support are introduced.

### Options

| Option | Default | Description |
| --- | --- | --- |
| `provider` | `cloudflare` | `cloudflare` or `fast` |
| `latencyUrl`, `downloadUrl`, `uploadUrl` | Provider URLs | HTTP(S) endpoint overrides |
| `latencySamples` | `5` | HTTP latency requests; integer 1–100 |
| `stages` | `['latency', 'download', 'upload']` | Ordered, unique list of measurements to execute |
| `uploadSizeMB` | `10` | Fixed-mode upload payload in MiB; 1 byte–100 MiB (still validated in adaptive mode) |
| `measurementMode` | `fixed` | `fixed` or `adaptive` |
| `adaptive` | See below | Per-field throughput settings |
| `connectionQuality` | Disabled | Per-field adaptive-only quality settings; see below |
| `providerTimeoutMs` | `15000` | Provider discovery deadline |
| `latencyTimeoutMs` | `15000` | Deadline for the **entire** latency batch |
| `downloadTimeoutMs` | `60000` | Download deadline including response body |
| `uploadTimeoutMs` | `60000` | Upload deadline |
| `signal` | — | Caller-provided `AbortSignal` |
| `saveHistory` | `false` | Persist successful results |
| `historyFile` | `~/.netblip/history.json` | History file override |
| `onProgress` | — | Callback receiving `{ stage, provider }` |

The four deadline options must be integer milliseconds between **1 and 300,000**. Invalid configurations are rejected before a test begins.

### Run individual measurements

Use `--only` in the CLI or `stages` in the programmatic API to test one or two metrics without running the other stages:

```bash
npx netblip --only download
npx netblip --only latency
npx netblip --only upload
npx netblip --only latency,download
```

```js
const result = await speedtest({ stages: ['download'] })
// { download: 94.2, unit: 'Mbps', provider: 'cloudflare' }
```

The response **omits unselected metrics**, but always contains `unit` and `provider`. Stages execute in the order provided. `stages` must be a non-empty array of unique values from `latency`, `download`, and `upload`.

**History and watch mode:** history/trend records require all three metrics. Partial runs cannot use `--save` or `saveHistory: true`. `--only` is not supported with `--watch`, since watch mode always saves complete results.

### Cancellation

```js
import { speedtest } from 'netblip'

const controller = new AbortController()

// Example: cancel from an event handler elsewhere by calling controller.abort().
const result = await speedtest({
  signal: controller.signal,
  downloadTimeoutMs: 30_000,
  uploadTimeoutMs: 30_000
})
```

A deadline produces an error with `code: 'NETBLIP_TIMEOUT'`; caller cancellation produces `code: 'NETBLIP_ABORTED'`. Both include a `stage` field. NetBlip signals the underlying fetch or native HTTP(S) request and cleans up where supported; a non-cooperative transport cannot always be forcibly terminated. In adaptive mode a planned measurement deadline is a normal stopping condition, not a hard timeout. No positive measured sample produces `NETBLIP_NO_SAMPLE` with a `stage` field. Failed or cancelled measurements do not save a partial result.

### Configuration

Configuration precedence, from lowest to highest:

```text
built-in defaults → config file → environment variables → speedtest(options)
```

NetBlip checks `NETBLIP_CONFIG` first, then `./netblip.config.json`, then `~/.netbliprc`. An explicit path wins even if missing or malformed; unreadable or malformed JSON warns and falls back to defaults plus environment/runtime overrides, not another file. The `adaptive` and `connectionQuality` objects merge per field. Every supplied quality field must validate even if disabled or overridden; unknown adaptive/quality keys reject. See [netblip.config.example.json](./netblip.config.example.json) for a strict JSON starting point matching built-in defaults; null endpoint overrides use provider discovery and a null history path uses the default/environment path. Keep callbacks and signals in runtime options, not JSON.

Useful environment variables:

```bash
NETBLIP_PROVIDER=cloudflare
NETBLIP_LATENCY_SAMPLES=5
NETBLIP_UPLOAD_SIZE_MB=10
NETBLIP_PROVIDER_TIMEOUT_MS=15000
NETBLIP_LATENCY_TIMEOUT_MS=15000
NETBLIP_DOWNLOAD_TIMEOUT_MS=60000
NETBLIP_UPLOAD_TIMEOUT_MS=60000
NETBLIP_SAVE_HISTORY=1
NETBLIP_HISTORY_FILE=/path/to/history.json
```

You can also override individual endpoints with `NETBLIP_LATENCY_URL`, `NETBLIP_DOWNLOAD_URL`, and `NETBLIP_UPLOAD_URL`. Only HTTP and HTTPS URLs are accepted.

## History and trends

Results are **not saved by default** during a one-off test. Enable history with `--save`, `saveHistory: true`, `NETBLIP_SAVE_HISTORY=1`, or the corresponding config-file setting.

```bash
npx netblip --save
npx netblip --history
npx netblip --clear
```

```js
import { speedtest, loadHistory } from 'netblip'

await speedtest({ saveHistory: true })
const history = loadHistory() // or loadHistory('/path/to/history.json')
// Raw JSON is not validated. Pass only caller-validated complete records to computeTrends.
console.log(history.length)
```

For typed consumers, `loadHistory()` returns `Array<unknown>` and `computeTrends` accepts validated `ReadonlyArray<HistoryEntry>` and can return `null`. Do not cast raw data to `HistoryEntry[]`; see the [fixed-only validator and mixed-history guidance](https://github.com/brynmrk/netblip/blob/main/docs/TYPESCRIPT_USAGE.md#history-and-trends).

History is stored as JSON at `~/.netblip/history.json`, unless `historyFile` or `NETBLIP_HISTORY_FILE` overrides it. For programmatic reads, pass a custom config-file history path explicitly to `loadHistory(path)`; the helper otherwise uses the environment or default path. The CLI honors that same path for `--history` and `--clear`. Clearing a history file that does not yet exist succeeds without creating one.

### Watch mode

```bash
npx netblip --watch 60 --alert-below 10
```

Watch mode runs the full test repeatedly, **always saves successful results**, and reports a rolling summary after a successful attempt numbered 5, 10, 15, and so on, provided at least five history entries exist. SIGINT/SIGTERM cancel the active test or interval wait where the platform delivers those signals. Windows forced termination is not graceful cancellation. Watch intervals have a 10-second minimum.

**Bandwidth warning:** At a 60-second start-to-start interval (up to 1,440 runs/day), default fixed Cloudflare payload is approximately 25 MB down + 10 MiB up per run (~51.1 GB/day). Default adaptive budgets are 50 MiB download + 20 MiB attempted upload per run (70 MiB, ~98.4 GiB/day). Warmup shares these budgets. These are application payload estimates, not hard wire-traffic caps: buffering, protocol overhead, latency/discovery requests and failed transfers can add traffic. Quality-enabled watch adds up to 64 loaded probes per full run at the default cap (128 at the maximum cap), in addition to the existing idle batch; at 1,440 runs/day that is up to 92,160 additional requests/day at defaults, not a bandwidth estimate. Short windows often use fewer. Runs do not overlap; slow runs reduce frequency. Use smaller budgets or longer intervals on metered connections.

## Contributing and security

See [CONTRIBUTING.md](./CONTRIBUTING.md) for development and pull request guidance, and [SECURITY.md](./SECURITY.md) for supported versions and private vulnerability reporting.

## Development

```bash
npm ci
npm test
```

GitHub Actions runs the native `node:test` suite on Ubuntu (Node.js 18, 22, 24) and Windows (Node.js 18, 24), with watch-mode smoke tests, package validation and npm security audits. Tests use mocked responses and local loopback servers, including isolated packed and published-baseline installations (`npm run test:packed` and `npm run test:packed -- --published`). The v0.5.0 candidate also has a required packed TypeScript matrix (5.9.3 and 7.1.2 on Ubuntu/Windows Node 24 hosts, Node16/NodeNext/Bundler resolution and emitted ESM on Node 18/24). Compiler tooling is isolated from the dependency-free root package. Passing tests are not a guarantee of real-world throughput accuracy.

## License

[MIT License](./LICENSE).

## Adaptive configuration

Fixed mode remains the default. With v0.4.0 installed, import `speedtest` from `netblip` (or `./src/index.js` in a development checkout) and call `speedtest({ measurementMode: 'adaptive', adaptive: { durationMs: 5000, warmupDurationMs: 1000 } })`. `--measurement-mode fixed` explicitly selects fixed mode.

Configuration precedence is defaults, JSON file, environment, runtime/CLI; adaptive fields merge individually. Set `NETBLIP_MEASUREMENT_MODE` to fixed or adaptive. Adaptive options:

| JSON/API key | CLI flag | Environment suffix (NETBLIP_ADAPTIVE_) | Default | Range |
|---|---|---|---:|---|
| durationMs | --duration-ms | DURATION_MS | 5000 | 250–30000 |
| warmupDurationMs | --warmup-duration-ms | WARMUP_DURATION_MS | 0 | 0–30000 |
| maxDownloadBytes | --max-download-bytes | MAX_DOWNLOAD_BYTES | 52428800 | 1–104857600 |
| maxUploadBytes | --max-upload-bytes | MAX_UPLOAD_BYTES | 20971520 | 1–104857600 |
| maxUploadProbeBytes | --max-upload-probe-bytes | MAX_UPLOAD_PROBE_BYTES | 8388608 | 1–8388608 |

All values are integers. The effective per-request upload cap is the smaller of `maxUploadProbeBytes` and `maxUploadBytes`; saved methodology records that effective cap. Duration plus warmup must be strictly below each selected throughput stage timeout. `uploadSizeMB` affects only fixed measurement. Unknown adaptive keys are rejected; adaptive settings are validated even in fixed mode. Adaptive endpoint overrides must be HTTP(S) URLs without embedded username/password. Warmup shares byte and request limits (128 per stage) and timeout but contributes neither bytes nor elapsed time to the measured result. Each stage stops at its duration, byte budget or 128-request limit, whichever comes first. Mbps is aggregate measured bytes × 8 / measured elapsed seconds / 1,000,000, rounded once; elapsed time includes measured-phase probe preparation, request/response time and gaps (including between-probe cleanup), but excludes warmup and cleanup after the measured stop where a stop time has been recorded. No outlier removal. A stage with no positive measured sample rejects with NETBLIP_NO_SAMPLE. Adaptive download requires HTTP 200, a readable identity-encoded body and no Content-Range; it counts consumed bytes, not wire traffic. Adaptive upload uses native HTTP(S), requires HTTP 2xx acknowledgement after local request completion and reserves attempted bytes before dispatch. Upload counts HTTP-acknowledged payload after local request completion, not guaranteed remote receipt. These are application goodput estimates, not link capacity. Cloudflare download sizes are bounded; Fast signed URLs and custom URLs are preserved. Fast upload uses Cloudflare unless overridden. Unexpected HTTP/protocol/transport failures reject the stage; no mid-stage provider switching or application retries. Live provider compatibility was validated on Node.js 18 and 24 on GitHub-hosted and residential ARM64 Linux networks ([#66](https://github.com/brynmrk/netblip/issues/66)); earlier Fast discovery timeouts were not reproduced under the default deadline, and their root cause remains unconfirmed.

Saved adaptive entries contain methodology version, effective settings, actual provider and endpoint categories, never endpoint URLs or tokens. Fast discovery separately caches an accepted API token locally in `~/.netblip/fast-token-cache.json` (24-hour freshness window; stale fallback is possible). Avoid sharing config files, cache files or unsanitized diagnostic output containing endpoint credentials or signed URLs. Quality-disabled results retain the published result shape. Quality-enabled full runs save version-2 methodology and a sanitized quality object (see below). Trends and watch summaries use the latest methodology cohort; legacy entries are fixed and retain their historical grouping (not necessarily comparable across providers). Quality-disabled adaptive v1 cohorts match actual provider, methodology version, effective duration/warmup/byte/probe settings, latency samples and endpoint categories. Quality-enabled v2 cohorts never mix with fixed or v1; compatible built-in Cloudflare runs additionally match effective quality settings, observer method and path categories. Quality-enabled Fast and custom endpoints remain single-run cohorts. Watch selects the cohort before taking up to five latest entries. Unknown or invalid adaptive methodology is isolated to the latest entry. Complete quality-bearing records with unrecognized metadata may retain their legacy throughput/latency summary, but no quality aggregate. CLI reports excluded counts when adaptive or quality history exists, if a complete comparable history summary can be produced. Custom adaptive endpoints are not comparable across runs and use only the latest entry. Existing history needs no migration.

## Connection quality configuration

These settings require v0.4.0 or later. From an installed package:

```js
import { speedtest } from 'netblip'

const result = await speedtest({
	measurementMode: 'adaptive',
	adaptive: {
		durationMs: 1500,
		maxDownloadBytes: 2097152,
		maxUploadBytes: 2097152,
		maxUploadProbeBytes: 262144,
	},
	latencySamples: 5,
	connectionQuality: {
		enabled: true,
		sampleIntervalMs: 250,
		probeTimeoutMs: 1000,
		maxProbesPerStage: 32,
	},
	saveHistory: true,
})
console.log(result.quality)
// Pass the same explicit historyFile path to loadHistory(path) if configured in JSON/API.
// Validate the returned raw records before passing them to computeTrends.
```

Use the same nested object in the JSON config. These fields merge individually (defaults, selected config file, environment, runtime/explicit CLI):

| API/JSON key | Default | Inclusive range | CLI | Environment |
| --- | --- | --- | --- | --- |
| enabled | false | boolean | --connection-quality / --no-connection-quality | NETBLIP_QUALITY_ENABLED |
| sampleIntervalMs | 250 | 100–5000 ms | --quality-interval-ms | NETBLIP_QUALITY_INTERVAL_MS |
| probeTimeoutMs | 1000 | 100–5000 ms | --quality-probe-timeout-ms | NETBLIP_QUALITY_PROBE_TIMEOUT_MS |
| maxProbesPerStage | 32 | 1–64 | --quality-max-probes | NETBLIP_QUALITY_MAX_PROBES |

Integer fields require integers in API/JSON and decimal integer strings in CLI/environment. Boolean env values are exact 0/1/true/false. Every supplied quality field must be valid even when overridden or disabled; unknown keys and duplicate/conflicting flags reject. Numeric settings do not enable quality or change measurement mode. Explicitly disable quality before selecting fixed if another layer enables it. No extra stage is inserted; progress events and stage order are unchanged.

Enabled runs add `quality` to the existing result, with version 1, unit ms, probeEndpoint, probeMethod, and selected `idle`, `download`, `upload` summaries. The top-level latency uses the same idle observations with existing integer rounding; quality summaries use hundredths of a millisecond where representable. An unavailable quality metric is null, not zero. A phase needs at least three successful observations for avgMs, minMs, maxMs, p50Ms, p95Ms and jitterMs; p50/p95 are nearest-rank percentiles, jitter is mean absolute deviation from the mean, not packet loss. The loaded-minus-earlier-idle delta is signed and computed from unrounded means, only for comparable same-run observer identity/method; no idle or insufficient/unsupported data yields a null delta with a status. A negative delta is a valid observation, not proof that load improved the link.

HTTP elapsed probe timing includes client scheduling, DNS/TCP/TLS when needed, connection-pool and server delays. HEAD measures validated headers; Netflix CDN probes require a strict one-byte range response and EOF. No redirect retries. Download observations occur only after accepted payload progress during a measured request; upload observes the local submitted/connected-to-finish interval, not server receipt or the later acknowledgement wait. Warmup and between-request gaps do not qualify. Fast upload normally loads Cloudflare while probing Netflix; custom paths are unknown, and even same-provider categories do not prove the same route or server. The measurement may not saturate a link. Three samples give a coarse p95; short loads can yield no valid loaded observations without a throughput error.

Probe overhead is separate from goodput: up to one outstanding probe per invocation (including cleanup), no catch-up burst, at most 100 idle plus 64 per load stage, no probe request body, and zero HEAD/one range accepted response bytes per successful probe. HTTP/TLS headers, connection setup and rejected or buffered traffic are not bounded by that accepted-byte count. Probes do not extend planned or hard measurement deadlines. A loaded probe failure alone does not fail successful throughput; all idle probes failing still rejects the measurement. No successful full result means no history append.

History requires all stages. Old files need no migration. `computeTrends` adds quality only for recognized v2 cohorts: per-phase valid-run counts and equal-run means of reported metrics, not pooled percentiles; loaded phases also expose valid delta counts/means. Unknown/malformed metadata isolates a record and invalid phase/delta data is excluded. Fast/custom v2 remain singleton cohorts, even with matching settings. Watch selects the latest cohort before taking its last five entries and does not mix enabled/disabled runs. No quality grades or direction classifications. Raw signed URLs, samples and credentials are not stored in quality metadata; provider token cache and user configuration remain separate.

Detailed [quality API, configuration and output](https://github.com/brynmrk/netblip/blob/main/docs/CONNECTION_QUALITY.md), [approved measurement contract](https://github.com/brynmrk/netblip/blob/main/docs/CONNECTION_QUALITY_CONTRACT.md), and [bounded live validation](https://github.com/brynmrk/netblip/blob/main/docs/QUALITY_LIVE_VALIDATION.md) are maintained in the repository (the current npm files allowlist includes runtime source, executable and example config, not the docs directory). The reviewed #97 implementation head has 44 accepted live/injected/native scenario executions on Linux x64/ARM64 Node 18/24; this is compatibility evidence, not a throughput accuracy benchmark or proof of leak-free behavior.
