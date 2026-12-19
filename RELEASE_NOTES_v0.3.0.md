# NetBlip v0.3.0 — Measurement Engine Improvements

Prepared release notes; publish only after the approved release commit passes CI and npm Trusted Publishing is verified. This document describes changes since v0.2.3.

## Highlights

- Opt-in adaptive download and upload with configurable duration, warmup, application payload budgets and request limits (#44–49). Fixed-size measurements remain the default.
- Sequential bounded probes and elapsed-time aggregate goodput; warmup consumes the shared budget but is excluded from the reported throughput.
- Adaptive downloads require HTTP 200 and identity encoding; Fast signed URLs are preserved. Adaptive uploads use native HTTP(S) and count acknowledged payload only after local request completion.
- Preserve existing ESM exports, CLI entry point, result shape, partial-stage behavior, provider selection, progress and cancellation. No history migration required.
- Adaptive history records include methodology and effective settings, with comparable-cohort trend/watch summaries and custom endpoint isolation.
- Native `node:test`, zero external runtime and development dependencies, expanded Windows/watch/packed-consumer coverage and npm audit gates.

## Getting started

After publication:

```bash
npm install netblip@0.3.0
npx netblip@0.3.0 --adaptive --duration-ms 5000 --warmup-duration-ms 1000
```

```js
import { speedtest } from 'netblip'

const result = await speedtest({
  measurementMode: 'adaptive',
  adaptive: {
    durationMs: 5000,
    maxDownloadBytes: 10 * 1024 * 1024,
    maxUploadBytes: 2 * 1024 * 1024
  }
})
```

## Compatibility and limitations

- Tested on Ubuntu Node.js 18/22/24 and Windows Node.js 18/24. Prefer a maintained Node.js version; compatibility testing does not imply upstream security support.
- Fixed mode retains its existing defaults. Adaptive settings are validated even in fixed mode; `uploadSizeMB` controls fixed uploads only.
- Adaptive stages without a positive measured sample reject with `NETBLIP_NO_SAMPLE`; hard deadline and caller cancellation retain their existing error codes. Failed/cancelled runs do not persist partial history.
- Default adaptive payload budgets are 50 MiB download and 20 MiB attempted upload per run; at 60-second watch intervals this can approach 98.4 GiB/day before overhead. Use smaller budgets or longer intervals on metered links.
- Measurements are application goodput and HTTP RTT, not link capacity or ICMP ping. Fast uses Netflix CDN for download/latency and Cloudflare for upload unless overridden, and can fall back to Cloudflare. Earlier Fast discovery timeouts were not reproduced at the default 15-second deadline; the original root cause remains unconfirmed.

## Validation evidence

All five release gates (#66–70) are closed. Implementation main commit `ac8871d` passed [eight CI checks](https://github.com/brynmrk/netblip/actions/runs/50475636728): 1060 tests, ten installed packages, 15 CLI and 15 API measurements, ten help checks, five watch smoke checks, two Windows timeout regressions, package/license verification and both npm audits with zero reported vulnerabilities. [Live validation](https://github.com/brynmrk/netblip/issues/66#issuecomment-7865351286) passed 40/40 scenarios on the reviewed implementation head across GitHub-hosted and residential Raspberry Pi ARM64 Node 18/24 environments. These establish compatibility, not accuracy guarantees.

See [README](./README.md), [roadmap](./ROADMAP.md) and [release checklist](./RELEASE.md). Release-preparation CI, post-merge CI, registry version availability and publication/provenance verification are separate gates.
