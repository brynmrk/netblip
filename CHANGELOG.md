# Changelog

Notable changes to NetBlip. See [GitHub releases](https://github.com/brynmrk/netblip/releases) for published versions and [ROADMAP.md](./ROADMAP.md) for planned work.

## [v0.5.0](https://github.com/brynmrk/netblip/releases/tag/v0.5.0) — 2026-12-21

### Added
- First-party root ESM TypeScript declarations for measurement options/results, connection quality, structured errors, history records, trends and default/named imports (#104–107).
- Strict packed-consumer matrix with exact TypeScript 5.9.3 and 7.1.2 pins, Node 18/24 typing fixtures, three module-resolution modes and emitted ESM loopback tests (#108).
- Typed usage guide and compile-checked examples; supported JSON configuration fields mirror runtime defaults (#109).

### Changed
- Candidate identity follows the checkout manifest and lock rather than a hardcoded published version; consolidated readiness audit and release checklist (#110).
- Types-first root export preserves the existing JavaScript target and exact runtime exports. No runtime dependencies, build/install hooks or JavaScript engine changes.

### Compatibility and limitations
- Node.js 18/22/24 runtime CI; compiler hosts Ubuntu/Windows Node 24. ESM only, no CommonJS/browser target or claim for untested compiler versions.
- Optional metrics, nullable quality statistics and trends, and unknown raw history require narrowing/validation. No history migration or runtime schema validator. Existing measurement limitations remain.
- [v0.5.0 release notes](./RELEASE_NOTES_v0.5.0.md), [typed usage](./docs/TYPESCRIPT_USAGE.md), [readiness acceptance](https://github.com/brynmrk/netblip/issues/110#issuecomment-7896163437). Published and independently registry/provenance verified; see [publication evidence](./RELEASE.md#v050-publication-verification-and-finalization). [Finalization CI and tracker closure accepted](https://github.com/brynmrk/netblip/pull/119#issuecomment-7897457684); #103 closed.

## [v0.4.0](https://github.com/brynmrk/netblip/releases/tag/v0.4.0) — 2026-12-20

### Added
- Opt-in adaptive HTTP connection-quality summaries for idle/download-loaded/upload-loaded phases, nearest-rank p50/p95, mean-absolute-deviation jitter, signed comparable latency increases and explicit unavailable statuses.
- Bounded shared probe lifecycle, strict HEAD/one-byte range validation, CLI/API/JSON/environment controls and sanitized endpoint path categories.
- Version-2 quality history, compatible cohorts, equal-run metric means and valid-run counts in history/watch; Fast/custom quality runs isolated.
- Deterministic and native resource regression tests, plus opt-in live validation on residential ARM64 and GitHub Ubuntu Node 18/24.

### Changed
- Internal watch-test scheduler seam (#99) eliminates unnecessary test waits while retaining real subprocess/loopback assertions and native cancellation checks. Accepted main CI recorded 809 → 30 summed runner-seconds (96.29% reduction), 1860 test executions, and unchanged smoke/audit coverage.

### Compatibility and limitations
- Fixed remains default; quality is disabled by default and adaptive-only. Existing public exports, disabled result shape and legacy/v1 history formats retained without migration. No new external dependencies or quality alert thresholds.
- HTTP probe timing is not ICMP, packet loss, link saturation, a subjective grade or a throughput accuracy claim. Short loads may have insufficient samples; provider paths may differ; resource snapshots do not establish leak freedom.
- See [quality documentation](./docs/CONNECTION_QUALITY.md), [live validation](./docs/QUALITY_LIVE_VALIDATION.md), [release readiness](./docs/QUALITY_RELEASE_READINESS.md), and [v0.4.0 release notes](./RELEASE_NOTES_v0.4.0.md). Published and independently verified; [acceptance evidence](https://github.com/brynmrk/netblip/pull/101#issuecomment-7881173707).

## [v0.3.0](https://github.com/brynmrk/netblip/releases/tag/v0.3.0) — 2026-12-19

### Added
- Opt-in bounded adaptive throughput measurements, warmup, aggregate sampling and CLI/API/configuration controls (#44–49).
- Deterministic simulated-network, live provider and installed-consumer validation.
- Adaptive history methodology metadata, cohort-based trends and watch summaries.

### Changed
- Native Node.js test runner and zero external development dependencies; expanded Windows, watch and package verification.
- Native HTTP(S) adaptive upload acknowledgement and explicit no-sample behavior.
- Stable-only release guard, monotonic npm latest protection and provenance verification checklist.

### Compatibility
- Fixed measurement remains default; existing public result shape and exports preserved. No history migration.
- Node.js 18/22/24 test matrix and zero runtime dependencies retained.
- See [v0.3.0 release notes](./RELEASE_NOTES_v0.3.0.md) for limits, usage and evidence.

## v0.2.3

- Node.js 18 crypto compatibility and selective measurement stages (#1).
- Fast token refresh and provider fallback improvements (#9).
- MIT license and package contents validation (#40).

## v0.2.2

- HTTP response validation, stage timeouts, cancellation, configuration and history fixes, safe CDN probes and Trusted Publishing.
- See [v0.2.2 release notes](./RELEASE_NOTES_v0.2.2.md).
