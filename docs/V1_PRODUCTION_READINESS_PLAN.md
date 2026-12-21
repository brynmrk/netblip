# NetBlip v1.0.0 production-readiness plan

**Status: planning proposal, not an implementation or release authorization.** Tracker [#120](https://github.com/brynmrk/netblip/issues/120). Exact audited main `73884d9d8558bf52c7ae52c66a0e923fb60e576c`, tree `8c47e52b7c72d10e9aa81cb5d758fbf3d19c5869`; published comparison 0.5.0 (original release source `c5b6c04715bd9b822a441e7468acf48779b439be`). [Finalization acceptance](https://github.com/brynmrk/netblip/pull/119#issuecomment-7897457684), [exact-main CI 50699734966](https://github.com/brynmrk/netblip/actions/runs/50699734966); #103 closed. Manifest remains 0.5.0 and root dependencies remain empty. No new measurements, tests, npm writes, vulnerability scans or private settings inspection were performed by this planning audit. Existing accepted evidence is the reference, not a new certification.

## Scope and gap audit

| Area | Observed baseline / gap | Planned gate |
| --- | --- | --- |
| Public API and versioning | src/index.js exports speedtest, loadHistory, computeTrends and same default identities; src/index.d.ts and measurement-types.d.ts plus #104 define structural types; README describes options but no formal 1.x stability policy. | #121, #122 |
| Runtime support | package.json native ESM root conditional types/default, no engines field; test.yml Ubuntu 18/22/24 and Windows 18/24. Node 18 is upstream EOL; 22/24/26 LTS on Dec 21 2026 ([official lifecycle](https://nodejs.org/en/about/previous-releases)). No macOS matrix. | #121, #123 |
| Contract tests | Existing 16-job aggregate, packed + exact registry runtime/typed tests. Need explicit stable-surface differential fixtures, rather than merely exercising each independently. | #122 |
| Persistence | src/history.js read/modify/write directly, bin/cli.js direct clear, providers.js best-effort token cache writes. Potential interruption/concurrency/durability/permission risks; not confirmed observed data loss. | #124 |
| Security and privacy | config/provider URL validation, timeout, token recovery and sanitized history exist. Review threat model, redirects, hostile responses, untrusted config/history, diagnostics and file boundaries; SECURITY.md still pre-1.0. | #125 |
| Lifecycle | Existing request/deadline/abort and watch tests; repeated/concurrent API and long watch evidence should be measured, not inferred from snapshots. | #126 |
| Measurement | v0.4.0 accepted 44 live/injected/native scenarios; v0.5.0 runtime source parity. Fresh bounded v1 evidence needed; provider variability and HTTP quality caveats remain. | #127 |
| Supply chain | publish.yml checks exact tag/version and native tests/pack, but full main typed CI prerequisite is procedural. Active Protect main ruleset enforces squash, resolved threads, Node.js tests and PR title; no required human approval count. Exact-head Codex/AI checks procedural. | #128 |
| Documentation and support | README, SECURITY, CONTRIBUTING and typed guides exist; need coherent stable support, deprecation, upgrade, failure recovery and release guidance. | #129 |
| Release decision | No current v1 readiness evidence; no dates or version actions committed. | #130 |

Findings are design/coverage gaps or risks, not blanket claims of confirmed vulnerabilities. Private Dependabot/trust settings require maintainer evidence; no new live tests or settings changes.

## Proposed compatibility guarantees (to be approved in #121)

- Stable root ESM named exports speedtest, loadHistory, computeTrends, default identity, public type surface, option defaults, config/ENV precedence, supported CLI flags and documented exit semantics. Preserve fixed mode default, adaptive and connection quality opt-in; existing units, partial-stage omission, quality null/status semantics, progress/error discriminants and history fixed/v1/v2. The contract issue classifies _uploadNote, fallback and output stability; do not make incidental human-readable strings contractual.
- SemVer 1.x: patch bug fixes preserving documented contract; minor backward-compatible additions and deprecations; breaking behavior, narrowing, removal or changed defaults requires major version and migration. Treat additions to closed discriminant unions as potential breaking changes. Proposed deprecation window at least one minor, with explicit security exception decisions; no silent changes. No new runtime exports, CJS, browser support, telemetry or dependency by default.
- Recommend maintained Node LTS (22/24/26 at audit); preserve all five original runtime jobs and Node 18 compatibility as legacy, not upstream security support. Add Node 26 Ubuntu/Windows and Windows 22, evaluate macOS with explicit support/cost decision, and document tested architecture/runtime/compiler combinations, minimum patch or latest-patch policy and engines range only after evidence. Keep TS 5.9.3/7.1.2 locked, Node16/NodeNext/Bundler resolution, real Node signals and ambient-independent declarations; no browser/runtime bundler promise.
- Security maintenance latest stable line proposed; private reporting and coordinated disclosure, no guaranteed response SLA, no absolute security/accuracy claim. Provider availability can vary. Keep zero runtime/root dev dependencies and isolated exact compiler locks.

## Dependency-ordered work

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

#121 is a design approval gate. #122 and #123 can proceed independently after that gate; #124/#125 depend on compatibility; #126 follows platform, persistence and security verification; #127 follows lifecycle, #128 may proceed independently once its dependencies pass. #129 consolidates accepted behavior; #130 is final readiness audit, not release authority. New work must use reviewed PRs after separate authorization. Issue states are authoritative; no artificial deadlines.

## Shared regression and measurable readiness floor

- Original 16 CI jobs and fail-closed aggregate, five runtime environments >=372 native tests/env (>=1,860 executions); 20 scheduler, 25 resource, 180 prior and 10 quality-watch regression executions. Zero failed/skipped/cancelled/todo; existing native suite <15s target per env. Additive tests only; extended bounded stress separate from fast native test timing.
- 10 installs and metadata/export/deep-import check groups (80 blocked imports), 40 legacy and 40 quality CLI/API checks, 20 help, five watch, two Windows timeout cleanups, five stalled-CDN environments; exact package inventory/LICENSE, root and isolated audits.
- Each candidate and published compiler matrix: four jobs, 12 bare checks, 24 native signal checks, 16 emitted compilations and executions, eight missing/any fault rejections, 24 doc groups (144 source-file compilations), four JSON/identity checks; retain original 72 assertions/75 negatives. Four published SRI checks; verified registry signature and SLSA identity, exact pinned published 0.5.0 independent of candidate.
- Added acceptance proposed by child issues: stable-surface differential fixtures and negative detection of regressions; new maintained-LTS/platform matrix; deterministic persistence/abort/adversarial tests; at least 100 bounded sequential and 20 concurrent loopback invocations per mode and >=100 simulated watch ticks; zero tracked pending operations/listeners/sockets after cleanup, no unhandled rejections. Establish coarse resource/time thresholds and concurrency bounds before running; report heap/RSS as observations, not leak-freedom claims. Controlled-rate repeated samples (proposed >=5/profile with justified tolerance) and bounded live provider checks under separately authorized bandwidth; preapprove required/optional scenario scope, budgets and tolerances; report inconclusive or unavailable required scenarios as blockers, not successes.
- No unresolved high/critical project security findings at readiness; only lower-severity residual risk may be explicitly accepted with rationale and mitigation; private settings and alerts require evidence; audits alone do not establish safety. No default or API incompatibility without explicit approved exception and migration. No skipped original gate.
- Each child requires exact reviewed SHA and complete CI, title/AI scan, clean exact-head Codex, explicit merge approval, identical merged tree and exact-main CI before closure. Audit all child records in #130; revalidate extended, differential and live evidence against the final readiness tree after relevant changes, or record a reviewed justification for unchanged evidence. Maintain manifest and pin 0.5.0 until separate release preparation and independent publication verification. No version bump, tag, publish or automatic issue closure. Later release decision requires explicit separate approval, exact source CI, independent registry/provenance and installed-package verification, then reviewed baseline advancement and finalization.

## Planning decisions and non-goals

Prioritize stability and operational correctness over new measurement features. Do not introduce CJS/browser distributions, root dependencies, performance marketing claims, live-provider scheduled load, unsupported platform guarantees, or breaking changes by default. Proposed new coverage increases CI costs; #123 and #128 must quantify cost and retain existing gates. No implementation begun by this document. #121 design work has been separately authorized; see the [proposed v1.x API and support contract](./V1_API_SUPPORT_CONTRACT.md). Contract acceptance and merge remain separately gated; dependent work has not been authorized.
