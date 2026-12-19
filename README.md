# netblip 🧩

> A lightweight Node.js CLI and library for measuring internet download speed, upload speed, and HTTP latency.

**Roadmap & release milestones:** [ROADMAP.md](./ROADMAP.md) — current release **v0.2.3**, next milestone **v0.3.0: Measurement Engine Improvements**.

**Zero runtime dependencies.** The current main branch also has zero external development dependencies. No API key or account is required for the built-in measurement providers. NetBlip makes requests to those providers; they can observe normal request information such as your IP address. NetBlip does not include a separate analytics/telemetry service.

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

The **latency measurement is an HTTP request round-trip time**, not an ICMP ping. Results depend on the selected CDN, connection conditions, protocol overhead, and server behavior. Download and upload measurements currently use one fixed-size request each; they are not adaptive multi-stream benchmarks.

### Providers

| Provider | Download | Upload | Latency | Notes |
| --- | --- | --- | --- | --- |
| Cloudflare (default) | Cloudflare | Cloudflare | Cloudflare | Uses `speed.cloudflare.com` endpoints |
| `fast` | Netflix CDN | **Cloudflare** | Netflix CDN | Fast.com CDN discovery depends on a token extracted from Fast.com's app; failures may trigger a full Cloudflare fallback |

When Fast.com is selected, **download and upload may be measured against different networks**. NetBlip reports the resolved provider and includes an informational upload note when applicable. When the Fast.com API explicitly rejects a token (HTTP 401/403), NetBlip refreshes it once before falling back to Cloudflare; see [issue #9](https://github.com/brynmrk/netblip/issues/9).

## Programmatic API

```js
import { speedtest, loadHistory, computeTrends } from 'netblip'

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

### Options

| Option | Default | Description |
| --- | --- | --- |
| `provider` | `cloudflare` | `cloudflare` or `fast` |
| `latencyUrl`, `downloadUrl`, `uploadUrl` | Provider URLs | HTTP(S) endpoint overrides |
| `latencySamples` | `5` | HTTP latency requests; integer 1–100 |
| `stages` | `['latency', 'download', 'upload']` | Ordered, unique list of measurements to execute |
| `uploadSizeMB` | `10` | Upload payload size in MiB; 1 byte–100 MiB |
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

A deadline produces an error with `code: 'NETBLIP_TIMEOUT'`; caller cancellation produces `code: 'NETBLIP_ABORTED'`. Both include a `stage` field. NetBlip aborts the underlying fetch where supported; a non-cooperative transport cannot always be forcibly terminated.

### Configuration

Configuration precedence, from lowest to highest:

```text
built-in defaults → config file → environment variables → speedtest(options)
```

NetBlip checks `NETBLIP_CONFIG` first, then `./netblip.config.json`, then `~/.netbliprc`. If no file is available, built-in defaults apply. See [netblip.config.example.json](./netblip.config.example.json) for a starting point.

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
import { speedtest, loadHistory, computeTrends } from 'netblip'

await speedtest({ saveHistory: true })
const history = loadHistory()
const trends = computeTrends(history)
```

History is stored as JSON at `~/.netblip/history.json`, unless `historyFile` or `NETBLIP_HISTORY_FILE` overrides it. The CLI honors that same path for `--history` and `--clear`. Clearing a history file that does not yet exist succeeds without creating one.

### Watch mode

```bash
npx netblip --watch 60 --alert-below 10
```

Watch mode runs the full test repeatedly, **always saves successful results**, and reports a rolling summary every five runs. Watch intervals have a 10-second minimum.

**Bandwidth warning:** Each default successful Cloudflare run transfers approximately **25 MB down and 10 MiB up**, excluding overhead. At a 60-second interval, this can exceed **50 GB per day**. Use a longer interval on metered connections.

## Contributing and security

See [CONTRIBUTING.md](./CONTRIBUTING.md) for development and pull request guidance, and [SECURITY.md](./SECURITY.md) for supported versions and private vulnerability reporting.

## Development

```bash
npm ci
npm test
```

GitHub Actions runs the native `node:test` suite on Ubuntu (Node.js 18, 22, 24) and Windows (Node.js 18, 24), with watch-mode smoke tests, package validation and npm security audits. Tests use mocked network responses; passing unit tests are not a guarantee of real-world throughput accuracy.

## License

[MIT License](./LICENSE).

## Adaptive measurement (unreleased v0.3.0 development)

Fixed mode remains the default. Opt in with `speedtest({ measurementMode: 'adaptive', adaptive: { durationMs: 5000, warmupDurationMs: 1000 } })` or `netblip --adaptive --duration-ms 5000 --warmup-duration-ms 1000` from a development checkout. `--measurement-mode fixed` explicitly selects fixed mode.

Configuration precedence is defaults, JSON file, environment, runtime/CLI; adaptive fields merge individually. Set `NETBLIP_MEASUREMENT_MODE` to fixed or adaptive. Adaptive options:

| JSON/API key | CLI flag | Environment suffix (NETBLIP_ADAPTIVE_) | Default | Range |
|---|---|---|---:|---|
| durationMs | --duration-ms | DURATION_MS | 5000 | 250–30000 |
| warmupDurationMs | --warmup-duration-ms | WARMUP_DURATION_MS | 0 | 0–30000 |
| maxDownloadBytes | --max-download-bytes | MAX_DOWNLOAD_BYTES | 52428800 | 1–104857600 |
| maxUploadBytes | --max-upload-bytes | MAX_UPLOAD_BYTES | 20971520 | 1–104857600 |
| maxUploadProbeBytes | --max-upload-probe-bytes | MAX_UPLOAD_PROBE_BYTES | 8388608 | 1–8388608 |

All values are integers. Duration plus warmup must be strictly below each selected throughput stage timeout. UploadSizeMB applies only to fixed measurement. Warmup shares byte and request limits (128 per stage) and timeout but contributes neither bytes nor elapsed time to the measured result. No outlier removal. A stage with no positive measured sample rejects with NETBLIP_NO_SAMPLE. Download counts consumed identity-encoded bytes, not wire traffic; upload counts HTTP-acknowledged payload after local request completion, not guaranteed remote receipt. These are application goodput estimates, not link capacity. Cloudflare download sizes are bounded; Fast signed URLs and custom URLs are preserved. Fast upload uses Cloudflare unless overridden. Live provider compatibility remains to be validated before release.

Saved adaptive entries contain methodology version, effective settings, actual provider and endpoint categories, never endpoint URLs or tokens. Returned results are unchanged. Trends and watch summaries use the latest methodology cohort; legacy entries are fixed. Custom adaptive endpoints are not comparable across runs and use only the latest entry. Existing history needs no migration.
