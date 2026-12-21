# v0.5.0 TypeScript release-readiness audit

Status: [#110 accepted and closed](https://github.com/brynmrk/netblip/issues/110#issuecomment-7896163437), 7/7 implementation readiness at `d5021b9fde77632e55fc6c4919d88a13c9c75ce9` ([CI 50690851726](https://github.com/brynmrk/netblip/actions/runs/50690851726), 12/12). **Readiness is not publication authorization.** The following audit is the historical pre-remediation snapshot. Audited main `33f5af5eac0bfed8a373a810f53952b1ec2bd9b1`, tree `83d40e8d3111c8d203070465572404f2c9d64ef0`, [post-merge CI 50653206287](https://github.com/brynmrk/netblip/actions/runs/50653206287) (push, attempt 1, 12/12 jobs and every step successful). The remediation was accepted through [PR #117](https://github.com/brynmrk/netblip/pull/117), exact-head review, authorized merge and exact-main CI before closure. Tracker [#103](https://github.com/brynmrk/netblip/issues/103) remains authoritative; [#110](https://github.com/brynmrk/netblip/issues/110) is the final readiness gate.

## Accepted child evidence

All six issues are closed completed; each final acceptance record establishes a reviewed PR, authorized squash merge and exact-main CI. The reviewed declaration contract is [#104](./TYPESCRIPT_CONTRACT.md).

| Issue | Accepted PR | Accepted main | Post-merge CI |
| --- | --- | --- | --- |
| [#104 contract](https://github.com/brynmrk/netblip/issues/104#issuecomment-7883985106) | #111 | `2d3c7555519a878dd1795f6e8d604a362d01616a` | [50605752928](https://github.com/brynmrk/netblip/actions/runs/50605752928) |
| [#105 measurement declarations](https://github.com/brynmrk/netblip/issues/105#issuecomment-7884230500) | #112 | `99c126281921590d997a71d38fd917ff67e82832` | [50607299082](https://github.com/brynmrk/netblip/actions/runs/50607299082) |
| [#106 history/default declarations](https://github.com/brynmrk/netblip/issues/106#issuecomment-7884444405) | #113 | `b348c72f4b4e477eea9072319a843274fa38b6ab` | [50609051025](https://github.com/brynmrk/netblip/actions/runs/50609051025) |
| [#107 package exports](https://github.com/brynmrk/netblip/issues/107#issuecomment-7884641137) | #114 | `4e25570558c47883f5ac5d55f5584cb79ef4259e` | [50609905750](https://github.com/brynmrk/netblip/actions/runs/50609905750) |
| [#108 packed compiler matrix](https://github.com/brynmrk/netblip/issues/108#issuecomment-7885148174) | #115 | `122d4a6cbce1dcd5365c46e1d3efd6f3f4b14915` | [50614199132](https://github.com/brynmrk/netblip/actions/runs/50614199132) |
| [#109 typed documentation](https://github.com/brynmrk/netblip/issues/109#issuecomment-7890746908) | #116 | `33f5af5eac0bfed8a373a810f53952b1ec2bd9b1` | [50653206287](https://github.com/brynmrk/netblip/actions/runs/50653206287) |

## Contract, runtime and package audit

- All four TypeScript contract blocks match the shipped declarations verbatim (three measurement/error blocks, one history block); the default declaration object also matches. Named/default runtime functions remain speedtest, loadHistory and computeTrends, no new runtime values. Optional results, quality status/delta narrowing, structural cancellation, unknown raw history, nullable trends and type-only errors remain as approved. No runtime validation guard or new class is exported.
- Git blob comparison of every src/*.js and bin/* file against both published release commit `6fbab4c2d7ab83ef2d6419627e97a42f4426ecb5` and final baseline main `3f4d6d3a3015a664a05c07ec148fb307cab2fd60` found no differences. Runtime tests are unchanged from accepted baseline; no new measurement behavior and no new live validation needed for this scope. Historical [quality live evidence](./QUALITY_LIVE_VALIDATION.md) is unchanged, not a new accuracy claim.
- Manifest: ESM, main ./src/index.js, top-level types ./src/index.d.ts, root export types first then default ./src/index.js, same CLI bin and files allowlist. No runtime/dev/optional/peer/bundled dependencies or build/install hooks. Root lock contains only package root. Both root lock version fields and manifest remain 0.4.0. Published baseline remains pinned to exact 0.4.0, no bundled types, legacy root string export.
- 25 candidate files versus 23 published files; only the two declaration files are added to the public inventory. Exact installed inventory, declarations byte parity, LICENSE, 10 metadata checks, 10 runtime export identities and eight blocked deep imports per install (80 total) passed on all five runtime environments. Compiler, fixtures, workflows, docs directory and lockfiles are not published.
- Both isolated compilers (5.9.3 and 7.1.2, including 21 TS7 native platform entries), Node typings 18.19.130/24.10.1 and undici-types 5.26.5/7.16.0 match their committed lock roots; all 27 non-root lock entries across four fixtures contain exact versions, public registry URLs and SHA-512 integrity fields. Locked npm ci, no install hooks; separate audits; no floating compiler fallback.

## Exact-main CI evidence

| Compiler host (Node 24) | TypeScript | Job | Bare | Signal | Emit | Runtime | Fault rejection | Docs | JSON |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Ubuntu | 5.9.3 | 156299219297 | 3 | 6 | 4 | 4 | 2 | 6 | 1 |
| Ubuntu | 7.1.2 | 156299219367 | 3 | 6 | 4 | 4 | 2 | 6 | 1 |
| Windows | 5.9.3 | 156299219504 | 3 | 6 | 4 | 4 | 2 | 6 | 1 |
| Windows | 7.1.2 | 156299219519 | 3 | 6 | 4 | 4 | 2 | 6 | 1 |
| Total | | | 12 | 24 | 16 | 16 | 8 | 24 | 4 |

All passed. Strict ES2022, noEmit, exactOptionalPropertyTypes, noUncheckedIndexedAccess, verbatimModuleSyntax, skipLibCheck false, resolvePackageJsonExports true. Core fixture has no ambient Node/DOM dependency; native signal and docs use separately locked Node 18/24 typings. Node16/NodeNext/Bundler resolution, installed declaration program inclusion, missing and any-declaration diagnostic rejections. Emitted ESM runs on Node 18 and 24; Bundler type-resolution only. 72 assertions (31+41) and 75 negative cases (40+35) retained. Package job 156299218968 additionally runs source fixture with 5.9.3 and validates LICENSE. Required aggregate job 156299550014 fails closed on any unsuccessful dependency.

Five extracted Markdown examples plus generated installed JSON source per group: 24 groups × 6 = 144 source-file compilations. Four JSON checks confirm byte parity, runtime defaults and file-based validator. Examples compile only, not live-executed. The history example intentionally validates only fixed/legacy records; mixed histories require a caller-owned complete schema. External configuration, numerical bounds and signal semantics still need runtime validation. See [typed usage](./TYPESCRIPT_USAGE.md), [quality guide](./CONNECTION_QUALITY.md) and contract.

| Runtime environment | Job | Tests | Native test seconds |
| --- | --- | ---: | ---: |
| Ubuntu Node 18 | 156299219288 | 372 | 5.042 |
| Ubuntu Node 22 | 156299219187 | 372 | 4.848 |
| Ubuntu Node 24 | 156299219309 | 372 | 5.124 |
| Windows Node 18 | 156299219316 | 372 | 7.450 |
| Windows Node 24 | 156299219293 | 372 | 5.554 |
| Total | | 1860 | 28.018 |

Zero failures, skips, cancellations or todos; all native test durations under 15 seconds (compiler setup separate). Unchanged runtime suite retains 20 scheduler, 25 resource, 180 previous and 10 quality-watch regressions. Direct logs in the accepted #109 evidence establish 10 runtime installations, 40 legacy CLI/API, 40 quality CLI/API, 10 legacy help, 10 quality help, 5 native watch, 2 Windows timeout and 5 stalled-CDN environments. All 13 isolated tooling audits and both root audits (job 156299219268) report zero vulnerabilities at execution time. Audit is not a guarantee of absence of vulnerabilities.

## Findings and remediation

1. **Release-preparation blocker:** typed-consumer previously required archive.version === '0.4.0'. This would reject any authorized version bump even if the archive was correct. Replace that assertion with checkout manifest identity, verify name and stable version, lock root identity and both version fields, actual pack name/version and each of the three installed consumer name/version pairs. Emit one successful identity marker per typed job. Keep the independent published runtime baseline pin exactly 0.4.0. No version is changed by this audit; the future bumped release head still needs full CI.
2. **Stale documentation:** the roadmap still reported 5/7, the contract described removed JSON pseudo-comment keys, and RELEASE.md described completed v0.4.0 finalization as pending. Correct these snapshots and add an unchecked v0.5.0 checklist; do not rewrite historical evidence.
3. **Publication gate boundary:** publish.yml is unchanged from the verified v0.4.0 workflow. Stable release/tag and repository checks, exact source SHA checkout, manifest/lock alignment, Node24/npm >=11.5.1, native tests, dry-run pack, registry monotonicity, existing-version skip and OIDC Trusted Publishing are compatible with declaration files under src/. The workflow does **not** itself rerun or enforce the full typed CI matrix; maintainer must verify exact reviewed release-head and main CI before separately authorizing publication. Preserve the existing publication process rather than broaden workflow changes in this audit. Historical [run 50585223014](https://github.com/brynmrk/netblip/actions/runs/50585223014) succeeded at the original v0.4.0 source; [independent publication acceptance](https://github.com/brynmrk/netblip/pull/101#issuecomment-7881173707) records exact signature/provenance and consumer evidence. This audit does not assert current Trusted Publisher settings, current registry latest or new provenance.

## Readiness decision and boundaries

The audited main passes every accepted implementation, compatibility, documentation and runtime gate. The version-assertion blocker was addressed and accepted in PR #117; the versioned release candidate requires its own full CI and review. No runtime source, public declarations, root or isolated manifests/locks, compiler pins, package inventory, publish workflow or baseline pin changes. No version bump, tag, publication, new live tests or registry release preflight performed.

Final acceptance verified all 12 jobs, four candidate identity markers, all prior compiler/documentation/runtime checks, title/AI scanning, clean exact-head Codex review, identical merged tree and post-merge CI; #110 closed and #103 at 7/7. This was the historical readiness decision. v0.5.0 was separately approved, merged, published and independently registry/provenance verified; follow the [publication and finalization record](../RELEASE.md#v050-publication-verification-and-finalization) for exact registry-consumer evidence and completed acceptance. No CommonJS/browser/other compiler versions guaranteed; no runtime migration or measurement accuracy claim.

## Finalization (supersedes the historical audit status)

[Finalization acceptance](https://github.com/brynmrk/netblip/pull/119#issuecomment-7897457684): squash-merged main `73884d9d8558bf52c7ae52c66a0e923fb60e576c`, identical reviewed tree `8c47e52b7c72d10e9aa81cb5d758fbf3d19c5869`, [exact-main CI 50699734966](https://github.com/brynmrk/netblip/actions/runs/50699734966) passed 16/16 jobs and every step, 1,860 native tests, eight typed jobs, 288 documentation-file compilations, four registry SRI checks and all runtime/audit gates. Verified registry signature and SLSA v1 subject/source identity again; published pin and manifest 0.5.0, original tag unchanged at `c5b6c04715bd9b822a441e7468acf48779b439be`. [tracker #103 closed as completed](https://github.com/brynmrk/netblip/issues/103#issuecomment-7897458181) after full verification. No republish or version/tag change.
