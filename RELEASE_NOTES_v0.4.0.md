# NetBlip v0.4.0 — Connection quality

**Release candidate — unpublished.** Changes since v0.3.0. No release date or registry availability is claimed. The last independently verified published package and regression baseline are v0.3.0.

## Highlights

- Opt-in, adaptive-only HTTP connection quality: idle, download-loaded and upload-loaded latency, nearest-rank p50/p95, mean-absolute-deviation jitter, signed loaded-minus-idle differences and explicit unavailable reasons (#78–84).
- Bounded strict HEAD/one-byte range probes, separate request/byte/deadline budgets and sanitized endpoint categories. Probe bytes do not count as throughput.
- Version-2 quality history and comparable-cohort watch/trend summaries with equal-run means and valid-run counts (#85). Fixed and adaptive-v1 history remains readable without migration; Fast/custom quality cohorts are single-run.
- Live/provider, native resource and packed-consumer validation (#86–87). Internal watch-test scheduler optimization (#99) retains real subprocess and loopback coverage while reducing measured test execution time.

## Try the candidate from a source checkout

```bash
node bin/cli.js --adaptive --connection-quality --duration-ms 1500 --max-download-bytes 2097152 --max-upload-bytes 2097152
```

```js
import { speedtest } from './src/index.js'

const result = await speedtest({
  measurementMode: 'adaptive',
  connectionQuality: { enabled: true }
})
```

See [configuration and examples](./docs/CONNECTION_QUALITY.md) and [README](./README.md) for bounds and metered-link considerations. Published v0.3.0 does not support quality options.

## Compatibility and limitations

Fixed remains the default; quality is disabled by default. Quality-disabled exports, result shape and network behavior remain compatible. Node 18/22/24 Ubuntu and Node 18/24 Windows are covered; prefer a maintained Node version. Zero external runtime/development dependencies. No migration is required; older readers cannot produce v2 quality trends. HTTP probe latency is not ICMP, packet loss, proof of saturation, a subjective grade or a throughput accuracy claim. Short loads may yield insufficient samples; path differences and probe overhead affect interpretation. Resource snapshots do not establish leak freedom.

## Accepted implementation evidence

[#87 final acceptance](https://github.com/brynmrk/netblip/issues/87#issuecomment-7880693887) and [#99 final acceptance](https://github.com/brynmrk/netblip/issues/99#issuecomment-7880674878) are closed; all #78–87 implementation issues complete. Exact accepted main `bb1aaf30e3170f52ee6ac9b20c346632826fd0ac`, [CI 50582076193](https://github.com/brynmrk/netblip/actions/runs/50582076193): 8/8 checks, 372 tests per environment / 1860 total, zero failures/skips/cancellations/todo, 20 scheduler, 25 resource and 180 prior regression executions, 10 quality watch integrations, 10 installations, 40 legacy CLI/API, 10 legacy help, 20 quality CLI/API, 5 quality help, 5 native watch smoke, 2 Windows timeout and 5 stalled-CDN environments, package/LICENSE and both audits (zero reported vulnerabilities). Test-step time fell from 809 to 30 summed runner-seconds (96.29%, 779 seconds saved); all five environments under 15 seconds. Observed CI timings are not guarantees.

[Bounded live validation](./docs/QUALITY_LIVE_VALIDATION.md) passed 44/44 live/injected/native scenarios on the reviewed #97 head `180d543538d8703f74683d8f99f941dcfd27d1b4`, not on the release head. No new live run claimed. See [readiness and remaining gates](./docs/QUALITY_RELEASE_READINESS.md) for exact review/CI links, registry verification blocker, and separate merge/publication approval. Release-head CI, review, post-merge and independent publication/provenance checks remain pending.
