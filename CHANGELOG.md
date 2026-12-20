# Changelog

Notable changes to NetBlip. See [GitHub releases](https://github.com/brynmrk/netblip/releases) for published versions and [ROADMAP.md](./ROADMAP.md) for planned work.

## v0.4.0 — release candidate (unpublished)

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
- See [quality documentation](./docs/CONNECTION_QUALITY.md), [live validation](./docs/QUALITY_LIVE_VALIDATION.md), and [release readiness](./docs/QUALITY_RELEASE_READINESS.md). See [v0.4.0 candidate release notes](./RELEASE_NOTES_v0.4.0.md). Manifest and lock versions are prepared for 0.4.0; last verified published version and pinned smoke baseline remain 0.3.0. Fresh registry verification, exact-release CI/review, merge and separately authorized publication remain pending.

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
