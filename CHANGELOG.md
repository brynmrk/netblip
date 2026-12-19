# Changelog

Notable changes to NetBlip. See [GitHub releases](https://github.com/brynmrk/netblip/releases) for published versions and [ROADMAP.md](./ROADMAP.md) for planned work.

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
