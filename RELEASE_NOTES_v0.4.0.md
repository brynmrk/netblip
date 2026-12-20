# NetBlip v0.4.0 — Connection quality

**Released December 20, 2026.** Changes since v0.3.0. [npm v0.4.0](https://www.npmjs.com/package/netblip/v/0.4.0) and [GitHub release](https://github.com/brynmrk/netblip/releases/tag/v0.4.0) are independently verified.

## Highlights

- Opt-in, adaptive-only HTTP connection quality: idle, download-loaded and upload-loaded latency, nearest-rank p50/p95, mean-absolute-deviation jitter, signed loaded-minus-idle differences and explicit unavailable reasons (#78–84).
- Bounded strict HEAD/one-byte range probes, separate request/byte/deadline budgets and sanitized endpoint categories. Probe bytes do not count as throughput.
- Version-2 quality history and comparable-cohort watch/trend summaries with equal-run means and valid-run counts (#85). Fixed and adaptive-v1 history remains readable without migration; Fast/custom quality cohorts are single-run.
- Live/provider, native resource and packed-consumer validation (#86–87). Internal watch-test scheduler optimization (#99) retains real subprocess and loopback coverage while reducing measured test execution time.

## Try the published package

```bash
npx netblip@0.4.0 --adaptive --connection-quality --duration-ms 1500 --max-download-bytes 2097152 --max-upload-bytes 2097152
```

```js
import { speedtest } from 'netblip'

const result = await speedtest({
  measurementMode: 'adaptive',
  connectionQuality: { enabled: true }
})
```

See [configuration and examples](./docs/CONNECTION_QUALITY.md) and [README](./README.md) for bounds and metered-link considerations. Quality options require v0.4.0 or later.

## Compatibility and limitations

Fixed remains the default; quality is disabled by default. Quality-disabled exports, result shape and network behavior remain compatible. Node 18/22/24 Ubuntu and Node 18/24 Windows are covered; prefer a maintained Node version. Zero external runtime/development dependencies. No migration is required; older readers cannot produce v2 quality trends. HTTP probe latency is not ICMP, packet loss, proof of saturation, a subjective grade or a throughput accuracy claim. Short loads may yield insufficient samples; path differences and probe overhead affect interpretation. Resource snapshots do not establish leak freedom.

## Accepted implementation evidence

[#87 final acceptance](https://github.com/brynmrk/netblip/issues/87#issuecomment-7880693887) and [#99 final acceptance](https://github.com/brynmrk/netblip/issues/99#issuecomment-7880674878) are closed; all #78–87 implementation issues complete. Exact accepted main `bb1aaf30e3170f52ee6ac9b20c346632826fd0ac`, [CI 50582076193](https://github.com/brynmrk/netblip/actions/runs/50582076193): 8/8 checks, 372 tests per environment / 1860 total, zero failures/skips/cancellations/todo, 20 scheduler, 25 resource and 180 prior regression executions, 10 quality watch integrations, 10 installations, 40 legacy CLI/API, 10 legacy help, 20 quality CLI/API, 5 quality help, 5 native watch smoke, 2 Windows timeout and 5 stalled-CDN environments, package/LICENSE and both audits (zero reported vulnerabilities). Test-step time fell from 809 to 30 summed runner-seconds (96.29%, 779 seconds saved); all five environments under 15 seconds. Observed CI timings are not guarantees.

[Bounded live validation](./docs/QUALITY_LIVE_VALIDATION.md) passed 44/44 live/injected/native scenarios on the reviewed #97 head `180d543538d8703f74683d8f99f941dcfd27d1b4`, not on the release head. No new live run claimed. See [release readiness](./docs/QUALITY_RELEASE_READINESS.md) for exact review/CI, publication and independent verification evidence.

## Publication and independent verification

Published December 20, 2026 from commit `6fbab4c2d7ab83ef2d6419627e97a42f4426ecb5` ([v0.4.0 release](https://github.com/brynmrk/netblip/releases/tag/v0.4.0)). [PR #101 release acceptance](https://github.com/brynmrk/netblip/pull/101#issuecomment-7880917181): exact-head CI 9/9, clean Codex review, post-merge [CI 50583989588](https://github.com/brynmrk/netblip/actions/runs/50583989588) 8/8, 372 tests per environment / 1860 total, all regression and smoke gates and both audits passed. [Trusted Publishing 50585223014](https://github.com/brynmrk/netblip/actions/runs/50585223014) passed 372/372 tests and published with public access and latest. [Independent publication acceptance](https://github.com/brynmrk/netblip/pull/101#issuecomment-7881173707): maintainer verified registry exact version and latest 0.4.0, 23 files, SHA-1 `01369968d96b4f1a6c158345fe4a792dc163d740`, SHA-512 `bd02a78d5a1c484f79626ddc6e7ba46c1731b1c574fa24c7188441374a20b361c8e1cac761795c0547101b3a72900df0d80f09f52a1797bb7407304466fd8e09`, one package with verified registry signature and verified SLSA v1 attestation (npm 11.21.3), exact artifact subject `pkg:npm/netblip@0.4.0`, repository `brynmrk/netblip`, workflow `.github/workflows/publish.yml`, tag `refs/tags/v0.4.0`, source SHA above, invocation run 50585223014 attempt 1 and [Sigstore log index 4503915968](https://search.sigstore.dev/?logIndex=4503915968). Clean exact install, zero external dependencies, zero reported vulnerabilities; checksum-verified registry tarball passed the isolated Linux Node 24.24.0 consumer harness (fixed/adaptive/quality-enabled and invalid-quality CLI/API, help, history/import/export/license checks). This is compatibility evidence, not a new live throughput validation.
