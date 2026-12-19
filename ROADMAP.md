# NetBlip Roadmap

> **Current release:** [v0.2.3](https://github.com/brynmrk/netblip/releases/tag/v0.2.3) · **Next feature milestone:** **v0.3.0 — Measurement Engine Improvements**

This file is the canonical, easy-to-find roadmap. It is linked near the top of the [README](./README.md). Versions and scope are plans, not release commitments; work is delivered through reviewed pull requests.

## Release milestones

| Release | Focus | Deliverables | Status |
| --- | --- | --- | --- |
| **v0.2.2** | Correctness and release automation | Timeouts/cancellation, input validation, CLI configuration/history, safe CDN probes, npm Trusted Publishing | ✅ Released |
| **v0.2.3** | Reliability & compatibility | [#1](https://github.com/brynmrk/netblip/issues/1) Node.js 18 + selective tests; [#9](https://github.com/brynmrk/netblip/issues/9) Fast.com token recovery and provider fallback; [#40](https://github.com/brynmrk/netblip/issues/40) MIT license and packaging | ✅ Released |
| **v0.3.0** | **Measurement Engine Improvements** | Adaptive-duration download/upload measurements, optional warmup, sample aggregation, deterministic tests against simulated networks | 📋 Planned |
| **v0.4.0** | Connection quality | Latency-under-load, jitter and bufferbloat signals with clear definitions and caveats | 📋 Planned |
| **v0.5.0** | Library and developer experience | Published TypeScript declarations, typed API surface, stable configuration examples | 📋 Planned |
| **v1.0.0** | Production-readiness | Documented API guarantees, compatibility policy, CI coverage, release and upgrade guidance | 📋 Planned |

## Current execution order

1. [#44](https://github.com/brynmrk/netblip/issues/44) — Design bounded adaptive throughput measurement contract.
2. [#45](https://github.com/brynmrk/netblip/issues/45) — Build deterministic simulated-network test harness.
3. [#46](https://github.com/brynmrk/netblip/issues/46) — Implement bounded adaptive download measurement.
4. [#47](https://github.com/brynmrk/netblip/issues/47) — Implement bounded adaptive upload measurement.
5. [#48](https://github.com/brynmrk/netblip/issues/48) — Add optional warmup and throughput sample aggregation.
6. [#49](https://github.com/brynmrk/netblip/issues/49) — Expose adaptive measurement configuration and document methodology.

Release v0.2.3 was published through Trusted Publishing with signed provenance. Independent registry lookup and installed-package smoke tests remain pending.

## v0.3.0 acceptance criteria (proposed)

- Run throughput probes for a configurable duration without hanging or transferring unbounded data.
- Preserve existing timeout, cancellation, progress, provider, and partial-stage behavior.
- Explain how warmup, throughput samples, and outliers affect reported Mbps.
- Test slow/fast/stalled/failing simulated streams; verify resource cleanup on abort.
- Keep backward-compatible defaults or document any intentional breaking API changes.

## How to track progress

- [GitHub issues](https://github.com/brynmrk/netblip/issues) — actionable work and bug reports.
- [GitHub pull requests](https://github.com/brynmrk/netblip/pulls) — implementation, review, and CI.
- [GitHub releases](https://github.com/brynmrk/netblip/releases) — shipped milestones.
- [npm package](https://www.npmjs.com/package/netblip) — the latest published installable version.

**Update this file when a milestone's scope or status changes.** Don't treat a merged PR as an npm release until publishing succeeds.
