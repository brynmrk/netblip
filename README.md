# netblip 🧩

> A lightweight Node.js CLI and library for measuring internet download speed, upload speed, and HTTP latency.

**Zero runtime dependencies.** No API key or account is required for the built-in measurement providers. NetBlip makes requests to those providers; they can observe normal request information such as your IP address. NetBlip does not include a separate analytics/telemetry service.

## Install

```bash
npm install netblip
```

Run without installing globally:

```bash
npx netblip
```

The automated test suite runs on **Node.js 22**. Node.js 18 compatibility is currently being tracked in [issue #1](https://github.com/brynmrk/netblip/issues/1).

## CLI

```bash
npx netblip                           # Run a complete test
npx netblip --provider fast           # Netflix CDN for download/latency
npx netblip --provider cloudflare     # Cloudflare (default)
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

When Fast.com is selected, **download and upload may be measured against different networks**. NetBlip reports the resolved provider and includes an informational upload note when applicable. Fast.com token handling is being improved in [issue #9](https://github.com/brynmrk/netblip/issues/9).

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

Numbers are examples. `download` and `upload` are in Mbps; latency values are in milliseconds. Individual measurement functions and `saveResult` are **not exported** from the package root at this time; `saveHistory` is an option to `speedtest()`, not an exported function.

### Options

| Option | Default | Description |
| --- | --- | --- |
| `provider` | `cloudflare` | `cloudflare` or `fast` |
| `latencyUrl`, `downloadUrl`, `uploadUrl` | Provider URLs | HTTP(S) endpoint overrides |
| `latencySamples` | `5` | HTTP latency requests; integer 1–100 |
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

## Development

```bash
npm ci
npm test
```

GitHub Actions runs the Jest suite on Node.js 22. Tests use mocked network responses; passing unit tests are not a guarantee of real-world throughput accuracy.

## License

MIT. See the `license` field in [package.json](./package.json).
