# NetBlip Roadmap

> **Current release:** [v0.5.0](https://github.com/brynmrk/netblip/releases/tag/v0.5.0) · **Next feature milestone:** **v1.0.0 — Production readiness** ([planning tracker #120](https://github.com/brynmrk/netblip/issues/120); implementation not authorized)

This file is the canonical, easy-to-find roadmap. It is linked near the top of the [README](./README.md). Versions and scope are plans, not release commitments; work is delivered through reviewed pull requests.

## Release milestones

| Release | Focus | Deliverables | Status |
| --- | --- | --- | --- |
| **v0.2.2** | Correctness and release automation | Timeouts/cancellation, input validation, CLI configuration/history, safe CDN probes, npm Trusted Publishing | ✅ Released |
| **v0.2.3** | Reliability & compatibility | [#1](https://github.com/brynmrk/netblip/issues/1) Node.js 18 + selective tests; [#9](https://github.com/brynmrk/netblip/issues/9) Fast.com token recovery and provider fallback; [#40](https://github.com/brynmrk/netblip/issues/40) MIT license and packaging | ✅ Released |
| **v0.3.0** | **Measurement Engine Improvements** | Adaptive-duration download/upload measurements, optional warmup, sample aggregation, deterministic tests against simulated networks | ✅ Released and verified |
| **v0.4.0** | Connection quality | Latency-under-load, jitter and bufferbloat signals with clear definitions and caveats | ✅ Released, independently verified and finalized ([#102 acceptance](https://github.com/brynmrk/netblip/pull/102#issuecomment-7883551581)) |
| **v0.5.0** | Library and developer experience | Published TypeScript declarations, typed API surface, stable configuration examples | ✅ Released, independently verified and finalized ([#119 acceptance](https://github.com/brynmrk/netblip/pull/119#issuecomment-7897457684), #103 closed) |
| **v1.0.0** | Production readiness | API guarantees, compatibility policy, reliability/security, CI coverage, release and upgrade guidance | 📋 [#120](https://github.com/brynmrk/netblip/issues/120) · 0/10 accepted; planning only |

## Completed security and engineering baseline (included in v0.3.0)

- [#51](https://github.com/brynmrk/netblip/issues/51) and [#54](https://github.com/brynmrk/netblip/issues/54): security remediation complete; maintainer dashboard confirmed zero open Dependabot alerts (35 closed).
- [#52](https://github.com/brynmrk/netblip/issues/52) and [#53](https://github.com/brynmrk/netblip/issues/53): Windows compatibility and mandatory npm audit gates.
- [#58](https://github.com/brynmrk/netblip/issues/58) / [#59](https://github.com/brynmrk/netblip/pull/59): native `node:test`, zero external runtime and development dependencies.
- [Post-merge CI #88](https://github.com/brynmrk/netblip/actions/runs/50436891279) at `36665ec`: 109 tests passed in each of five environments (Ubuntu Node 18/22/24, Windows Node 18/24), watch smoke and Windows process/CLI checks passed, both npm audits zero vulnerabilities.

These changes shipped in v0.3.0. The published smoke-test baseline was pinned to the verified v0.3.0 release until v0.4.0 independent publication verification.

## Completed implementation

1. [#44](https://github.com/brynmrk/netblip/issues/44) — Design bounded adaptive throughput measurement contract.
2. [#45](https://github.com/brynmrk/netblip/issues/45) — Build deterministic simulated-network test harness.
3. [#46](https://github.com/brynmrk/netblip/issues/46) — Implement bounded adaptive download measurement.
4. [#47](https://github.com/brynmrk/netblip/issues/47) — Implement bounded adaptive upload measurement.
5. [#48](https://github.com/brynmrk/netblip/issues/48) — Add optional warmup and throughput sample aggregation.
6. [#49](https://github.com/brynmrk/netblip/issues/49) — Expose adaptive measurement configuration and document methodology.

Issues #44–49 are complete and merged. Fixed mode remains default; adaptive mode is opt-in.

Release v0.2.3 was published through Trusted Publishing with signed provenance. Independent registry lookup and installed-package smoke tests passed on all five CI environments in #69.

## v0.3.0 release gates

| Issue | Gate | Status |
| --- | --- | --- |
| [#66](https://github.com/brynmrk/netblip/issues/66) | Live provider compatibility | Closed — residential and datacenter validation complete |
| [#67](https://github.com/brynmrk/netblip/issues/67) | Resource/memory validation | Closed |
| [#68](https://github.com/brynmrk/netblip/issues/68) | CLI/watch integration | Closed |
| [#69](https://github.com/brynmrk/netblip/issues/69) | Packed consumer compatibility | Closed |
| [#70](https://github.com/brynmrk/netblip/issues/70) | Documentation and release checklist | Closed |

[Final implementation post-merge CI 50475636728](https://github.com/brynmrk/netblip/actions/runs/50475636728) at `ac8871d`: eight checks passed, 212 tests per environment (1060 total), ten installations, fifteen CLI and fifteen API measurements, ten help checks, two Windows timeout regressions, five native watch smoke checks, both audits zero vulnerabilities. [Live provider validation](https://github.com/brynmrk/netblip/issues/66#issuecomment-7865351286): 40/40 live scenarios across the reviewed GitHub-hosted and residential ARM64 Node 18/24 environments. All five release gates are closed. See [release checklist and final evidence](./RELEASE.md) and [release notes](./RELEASE_NOTES_v0.3.0.md).

Published December 19, 2026 from commit `6cf7d55cdf1c4b1c21fa99e2482291ef52263d6f`. [Post-merge CI](https://github.com/brynmrk/netblip/actions/runs/50478450188) passed all eight checks (1060 tests); [Trusted Publishing](https://github.com/brynmrk/netblip/actions/runs/50479491593) passed 212/212 tests and published `netblip@0.3.0` with public access and `latest`. The maintainer independently confirmed npm `latest` and exact version, tarball SHA-1 `87be10d9e0eef121e52dd478d17950cda7479e08`, one verified registry signature and one verified provenance attestation with `npm audit signatures`, source repository `brynmrk/netblip`, workflow `.github/workflows/publish.yml`, tag `refs/tags/v0.3.0`, exact source SHA and [Sigstore log index 4486227360](https://search.sigstore.dev/?logIndex=4486227360). Clean residential Raspberry Pi ARM64 consumer (Node 24.24.0, npm 11.21.3): exact installation with no dependencies, license and help present, ESM exports and four bounded fixed/adaptive CLI/API loopback smoke checks passed. These are compatibility checks, not throughput accuracy evidence.

[Finalization PR #77 post-merge acceptance](https://github.com/brynmrk/netblip/pull/77#issuecomment-7866102969): [CI 50481078769](https://github.com/brynmrk/netblip/actions/runs/50481078769) at `a1591e8d9fe6df5810046978ba0185d222c560ea` passed eight checks, 1060 tests, ten installations, twenty CLI and twenty API measurements, ten help checks, two Windows timeout regressions, five stalled-CDN regression environments, five watch checks, package/license validation and both audits with zero reported vulnerabilities. This was the regression baseline for v0.4.0 implementation.

## v0.3.0 acceptance criteria

- Run throughput probes for a configurable duration without hanging or transferring unbounded data.
- Preserve existing timeout, cancellation, progress, provider, and partial-stage behavior.
- Explain how warmup, throughput samples, and outliers affect reported Mbps.
- Test slow/fast/stalled/failing simulated streams; verify resource cleanup on abort.
- Keep fixed-size measurement as the default; adaptive mode is opt-in and bounded by duration, application payload bytes and request count; memory is validated empirically, not a hard RSS cap.
- Preserve Node.js 18 compatibility, zero external dependencies, native tests and existing required CI/security gates.
- Count actual received download bytes and only acknowledged successful uploads; exclude warmup bytes/time from reported throughput and document aggregation.
- Preserve public result shape and existing CLI/config behavior; no version bump until release preparation.

## v0.4.0 — Connection quality

**Implementation tracker:** 10/10 issues closed. [#78 accepted](https://github.com/brynmrk/netblip/issues/78#issuecomment-7869653778), [#79 accepted](https://github.com/brynmrk/netblip/issues/79#issuecomment-7870073874), [#80 accepted](https://github.com/brynmrk/netblip/issues/80#issuecomment-7870370847), [#81 accepted](https://github.com/brynmrk/netblip/issues/81#issuecomment-7870662157), [#82 accepted](https://github.com/brynmrk/netblip/issues/82#issuecomment-7870944753), [#83 accepted](https://github.com/brynmrk/netblip/issues/83#issuecomment-7879370785), [#84 accepted](https://github.com/brynmrk/netblip/issues/84#issuecomment-7879724590), [#85 accepted](https://github.com/brynmrk/netblip/issues/85#issuecomment-7879985855), [#86 accepted](https://github.com/brynmrk/netblip/issues/86#issuecomment-7880244186); [#87 accepted](https://github.com/brynmrk/netblip/issues/87#issuecomment-7880693887). GitHub issue states are authoritative; update this section when scope, dependencies or completion change. Each issue lists acceptance criteria and regression constraints. Version 0.4.0 is published and independently verified.

| Order | Issue | Deliverable | Depends on |
| --- | --- | --- | --- |
| 1 | [#78](https://github.com/brynmrk/netblip/issues/78) | Define bounded connection quality measurement contract | — |
| 2 | [#79](https://github.com/brynmrk/netblip/issues/79) | Extend deterministic network harness for concurrent probes | #78 |
| 3 | [#80](https://github.com/brynmrk/netblip/issues/80) | Refactor latency sampling into reusable bounded primitives | #78, #79 |
| 4 | [#81](https://github.com/brynmrk/netblip/issues/81) | Implement download-loaded latency sampling | #80 |
| 5 | [#82](https://github.com/brynmrk/netblip/issues/82) | Implement upload-loaded latency sampling | #80 |
| 6 | [#83](https://github.com/brynmrk/netblip/issues/83) | Implement latency percentiles and bufferbloat indicators | #81, #82 |
| 7 | [#84](https://github.com/brynmrk/netblip/issues/84) | Integrate opt-in API, CLI and configuration | #83 |
| 8 | [#85](https://github.com/brynmrk/netblip/issues/85) | Integrate quality history, trends and watch mode | #84 |
| 9 | [#86](https://github.com/brynmrk/netblip/issues/86) | Validate live providers, resources and compatibility | #85 |
| 10 | [#87](https://github.com/brynmrk/netblip/issues/87) | Finalize documentation and release readiness | #86 |

Design contract for #78: [Connection quality measurement contract](./docs/CONNECTION_QUALITY_CONTRACT.md). Accepted through PR #89 and post-merge CI 50504484346.

Issues #78–87 are closed. [#87 final acceptance](https://github.com/brynmrk/netblip/issues/87#issuecomment-7880693887) reconciled documentation and the [release-readiness checklist and evidence](./docs/QUALITY_RELEASE_READINESS.md). [#99 final acceptance](https://github.com/brynmrk/netblip/issues/99#issuecomment-7880674878) separately optimized watch-test scheduling without dropping coverage: [accepted implementation CI](https://github.com/brynmrk/netblip/actions/runs/50582076193) passed eight checks, 372 tests per environment (1860 executions), 20 new scheduler, 25 resource/validator and 180 prior regression executions, and unchanged smoke/audit gates. Summed test-step time fell from 809 to 30 seconds (96.29%, 779 runner-seconds saved); all five environments under 15 seconds. This is measured CI runtime, not a billing or future-runtime guarantee. See [v0.4.0 release notes](./RELEASE_NOTES_v0.4.0.md). Separate publication approval was obtained and verified. Follow the accepted #78 contract for names, defaults, limits, sampling windows, statistics and supported mode combinations. Quality is opt-in and adaptive-only; fixed remains the default. No subjective letter grades in scope.

Published December 20, 2026 from commit `6fbab4c2d7ab83ef2d6419627e97a42f4426ecb5` ([v0.4.0 release](https://github.com/brynmrk/netblip/releases/tag/v0.4.0)). [PR #101 release acceptance](https://github.com/brynmrk/netblip/pull/101#issuecomment-7880917181): exact-head CI 9/9, clean Codex review, post-merge [CI 50583989588](https://github.com/brynmrk/netblip/actions/runs/50583989588) 8/8, 372 tests per environment / 1860 total, all regression and smoke gates and both audits passed. [Trusted Publishing 50585223014](https://github.com/brynmrk/netblip/actions/runs/50585223014) passed 372/372 tests and published with public access and latest. [Independent publication acceptance](https://github.com/brynmrk/netblip/pull/101#issuecomment-7881173707): maintainer verified registry exact version and latest 0.4.0, 23 files, SHA-1 `01369968d96b4f1a6c158345fe4a792dc163d740`, SHA-512 `bd02a78d5a1c484f79626ddc6e7ba46c1731b1c574fa24c7188441374a20b361c8e1cac761795c0547101b3a72900df0d80f09f52a1797bb7407304466fd8e09`, one package with verified registry signature and verified SLSA v1 attestation (npm 11.21.3), exact artifact subject `pkg:npm/netblip@0.4.0`, repository `brynmrk/netblip`, workflow `.github/workflows/publish.yml`, tag `refs/tags/v0.4.0`, source SHA above, invocation run 50585223014 attempt 1 and [Sigstore log index 4503915968](https://search.sigstore.dev/?logIndex=4503915968). Clean exact install, zero external dependencies, zero reported vulnerabilities; checksum-verified registry tarball passed the isolated Linux Node 24.24.0 consumer harness (fixed/adaptive/quality-enabled and invalid-quality CLI/API, help, history/import/export/license checks). This is compatibility evidence, not a new live throughput validation.

### v0.4.0 acceptance and regression gates

- Define comparable idle and loaded HTTP probe latency, p50/p95, existing mean-absolute-deviation jitter and signed loaded-minus-idle deltas; distinguish insufficient or unsupported samples from valid zero values. HTTP failure is not packet loss; loaded latency is not proof of saturated-link bufferbloat or real-world accuracy.
- Limit probe requests, bytes, concurrency and deadlines; no dispatch after stage completion, no leaked timers/sockets/promises, no extension of throughput hard deadlines, and no mixing probe bytes with goodput accounting. Preserve cancellation, signed URLs, provider/fallback, partial-stage behavior and native HTTP(S) upload acknowledgement.
- Quality disabled preserves v0.3.0 public exports, result shape, default fixed mode, existing adaptive behavior, progress events, history compatibility and request behavior. Quality history is versioned and cohort-aware; avoid secrets or signed URLs in stored metadata.
- Keep zero external runtime/dev dependencies, Node.js 18 compatibility, native tests, five-environment Ubuntu/Windows matrix, Windows timeout cleanup, watch smoke, package/license validation and both npm audits. Deterministic tests must not depend on public providers. Retain fixed/adaptive and quality coverage for both candidate and the independently verified v0.4.0 baseline. Advance future baselines only after independent verification.
- Record exact reviewed SHA, CI and post-merge acceptance for each issue; #86 and #87 require bounded live-provider, resource and packed-consumer evidence plus reconciled documentation. No version bump until separate release preparation approval; tagging/publishing require separate approval and independent registry/provenance checks.

## How to track progress

- [GitHub issues](https://github.com/brynmrk/netblip/issues) — actionable work and bug reports.
- [GitHub pull requests](https://github.com/brynmrk/netblip/pulls) — implementation, review, and CI.
- [GitHub releases](https://github.com/brynmrk/netblip/releases) — shipped milestones.
- [npm package](https://www.npmjs.com/package/netblip) — the latest published installable version.

**Update this file when a milestone's scope or status changes.** Don't treat a merged PR as an npm release until publishing succeeds.

## v0.5.0 — Library and developer experience

[Tracker #103](https://github.com/brynmrk/netblip/issues/103) sequences #104–110 (7/7 accepted). The [accepted TypeScript contract](./docs/TYPESCRIPT_CONTRACT.md), [packed compatibility matrix](https://github.com/brynmrk/netblip/issues/108#issuecomment-7885148174), [typed usage documentation (#109)](https://github.com/brynmrk/netblip/issues/109#issuecomment-7890746908) and [#110 final acceptance](https://github.com/brynmrk/netblip/issues/110#issuecomment-7896163437) retain implementation evidence; see [readiness CI 50690851726](https://github.com/brynmrk/netblip/actions/runs/50690851726) and [readiness audit](./docs/TYPESCRIPT_RELEASE_READINESS.md). Published v0.4.0 remains the historical runtime-only baseline. v0.5.0 includes both declarations; see [release notes](./RELEASE_NOTES_v0.5.0.md) and [publication record](./RELEASE.md#v050-publication-verification-and-finalization).

[Finalization acceptance](https://github.com/brynmrk/netblip/pull/119#issuecomment-7897457684): squash-merged main `73884d9d8558bf52c7ae52c66a0e923fb60e576c`, identical reviewed tree `8c47e52b7c72d10e9aa81cb5d758fbf3d19c5869`, [exact-main CI 50699734966](https://github.com/brynmrk/netblip/actions/runs/50699734966) passed 16/16 jobs and every step, 1,860 native tests, eight typed jobs, 288 documentation-file compilations, four registry SRI checks and all runtime/audit gates. Verified registry signature and SLSA v1 subject/source identity again; published pin and manifest 0.5.0, original tag unchanged at `c5b6c04715bd9b822a441e7468acf48779b439be`. [tracker #103 closed as completed](https://github.com/brynmrk/netblip/issues/103#issuecomment-7897458181) after full verification. No republish or version/tag change.

## v1.0.0 — Production readiness

[Tracker #120](https://github.com/brynmrk/netblip/issues/120) is authoritative for issue state and progress. The [proposed v1.x stability contract (#121)](./docs/V1_API_SUPPORT_CONTRACT.md) is under review. The [planning audit and proposed acceptance policy](./docs/V1_PRODUCTION_READINESS_PLAN.md) records the exact starting baseline, gaps, proposed compatibility guarantees and shared regression gates. **Planning only:** implementation requires separate authorization, starting with acceptance of #121; release preparation and publication require separate approvals.

| Order | Issue | Deliverable | Depends on |
| --- | --- | --- | --- |
| 1 | [#121](https://github.com/brynmrk/netblip/issues/121) | Stable API, SemVer and support contract | — |
| 2 | [#122](https://github.com/brynmrk/netblip/issues/122) | API/CLI differential compatibility | #121 |
| 3 | [#123](https://github.com/brynmrk/netblip/issues/123) | Maintained LTS/platform validation | #121 |
| 4 | [#124](https://github.com/brynmrk/netblip/issues/124) | History/token-cache durability | #121, #122 |
| 5 | [#125](https://github.com/brynmrk/netblip/issues/125) | Provider/config/diagnostic security | #121, #122 |
| 6 | [#126](https://github.com/brynmrk/netblip/issues/126) | Bounded lifecycle and resource stability | #122, #123, #124, #125 |
| 7 | [#127](https://github.com/brynmrk/netblip/issues/127) | Measurement methodology and bounded live providers | #123, #125, #126 |
| 8 | [#128](https://github.com/brynmrk/netblip/issues/128) | Release/CI supply-chain enforcement | #121, #123, #125 |
| 9 | [#129](https://github.com/brynmrk/netblip/issues/129) | Upgrade/operations/support docs | #121–128 |
| 10 | [#130](https://github.com/brynmrk/netblip/issues/130) | Readiness decision dossier | #121–129 |

Existing 0.5.0 regression gates remain mandatory and additive. Retain ESM, zero runtime/root dev dependencies, existing default behavior and exact verified published baseline until a separately verified successor. Do not remove Node 18 compatibility tests or promise upstream support for EOL Node lines. No version bump, tag or publish during planning/implementation.
