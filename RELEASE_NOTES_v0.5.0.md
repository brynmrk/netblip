# NetBlip v0.5.0 — Library and developer experience

**Published and independently registry/provenance verified.** v0.5.0 ships the typed ESM package; published v0.4.0 remains the historical runtime-only release.

## Highlights

- First-party handwritten TypeScript declarations for the root ESM entry: named and default imports, options/progress, fixed/adaptive and connection-quality results, structured errors, raw history and typed trends.
- Stable example JSON uses supported configuration keys and actual runtime defaults; no secrets, callbacks or signals in JSON.
- Compile-checked [typed usage guide](./docs/TYPESCRIPT_USAGE.md) and [connection quality examples](./docs/CONNECTION_QUALITY.md).
- Strict installed-package compiler gates on Ubuntu and Windows, TypeScript 5.9.3 and 7.1.2, Node16/NodeNext/Bundler resolution; emitted ESM tested on Node 18 and 24.

## Installation and migration

Install the exact published registry version:

```sh
npm install netblip@0.5.0
```

The JavaScript API and CLI remain unchanged; existing JavaScript consumers require no migration. The package contains its own declarations, with no runtime or root dev dependencies and no new lifecycle/build hook. Consumers manage their own TypeScript and Node tooling. Use `import type` for type-only names; no new runtime exports, CommonJS distribution or browser guarantee. Declaration coverage is verified at the pinned versions, not all compiler releases.

```ts
import { speedtest } from 'netblip'
import type { SpeedtestOptions } from 'netblip'

const options: SpeedtestOptions = { stages: ['download'], saveHistory: false }
const result = await speedtest(options)
if (result.download !== undefined) console.log(result.download, 'Mbps')
```

The public type contract deliberately models optional metrics and phase summaries, nullable quality statistics/deltas and trends, and raw `loadHistory(): Array<unknown>`. Validate caller-owned history before computing trends. Compile-time types do not validate effective configuration, numeric ranges, URLs or untrusted JSON. Existing v0.4.0 quality methodology and all limitations remain: HTTP elapsed probe latency is not ICMP, packet loss, link capacity or a universal bufferbloat grade. No new live throughput or accuracy claim.

## Accepted implementation evidence

All seven children of [#103](https://github.com/brynmrk/netblip/issues/103) accepted; [#110 final acceptance](https://github.com/brynmrk/netblip/issues/110#issuecomment-7896163437) at main `d5021b9fde77632e55fc6c4919d88a13c9c75ce9` and [CI 50690851726](https://github.com/brynmrk/netblip/actions/runs/50690851726) passed 12/12 jobs, 1,860 native tests, four candidate identity checks, 12 bare checks, 24 native signal checks, 16 emitted compilations and executions, eight fault-injection rejections, 72 assertions, 75 negative type cases, 24 documentation groups (144 source-file compilations), four JSON validations and all retained smoke and audit gates. Candidate inventory 25 files versus published baseline 23; LICENSE included. Runtime/CLI source matches v0.4.0 byte-for-byte. These are implementation-readiness results, not the final versioned release PR's CI.

The release PR passed full review and CI at the original v0.4.0 comparison pin. See [publication evidence and finalization gates](./RELEASE.md#v050-publication-verification-and-finalization) and [readiness audit](./docs/TYPESCRIPT_RELEASE_READINESS.md).

## Publication evidence

Published December 21, 2026 UTC (GitHub release created December 20 at 23:59:51 UTC) from commit `c5b6c04715bd9b822a441e7468acf48779b439be` ([release](https://github.com/brynmrk/netblip/releases/tag/v0.5.0)). [Release-preparation acceptance](https://github.com/brynmrk/netblip/pull/118#issuecomment-7896456140) and [exact-main CI 50692867469](https://github.com/brynmrk/netblip/actions/runs/50692867469) passed 12/12 jobs, 372 native tests per environment (1,860 total), all typed, smoke and audit gates. [Fresh preflight](https://github.com/brynmrk/netblip/pull/118#issuecomment-7897031515) and [Trusted Publisher readback](https://github.com/brynmrk/netblip/pull/118#issuecomment-7896986389) preceded the release. [Trusted Publishing run 50697909383](https://github.com/brynmrk/netblip/actions/runs/50697909383) completed successfully, published `netblip@0.5.0` with public access and `latest`, generated signed GitHub Actions provenance and recorded [Sigstore log index 4519031402](https://search.sigstore.dev/?logIndex=4519031402). The maintainer independently queried the official registry: exact version and latest 0.5.0, matching gitHead, 25 files, 153532 unpacked bytes, SHA-1 `75066221dda8e6f11f24784d80add797a1feb031`, SRI `sha512-Qa6PZ5gvDlyEVs7BJZL5XKDzeYszeSTYPIAIi4I4EFwbG6zk6lO0QZVWPoacXf2qyBbyic/5ef+r2iSGWKipCg==`, registry signatures and [SLSA v1 attestation](https://registry.npmjs.org/-/npm/v1/attestations/netblip@0.5.0). Clean exact install with scripts disabled added one package; npm reported zero vulnerabilities, one package with verified registry signature and one with verified attestation. These are maintainer-supplied terminal results, not a separate direct registry query by the PR author. The detailed attestation subject/source fields and full registry-installed runtime/typed consumer checks passed in finalization CI; #103 was closed after successful exact-main post-merge verification.

## Finalization

[Finalization acceptance](https://github.com/brynmrk/netblip/pull/119#issuecomment-7897457684): squash-merged main `73884d9d8558bf52c7ae52c66a0e923fb60e576c`, identical reviewed tree `8c47e52b7c72d10e9aa81cb5d758fbf3d19c5869`, [exact-main CI 50699734966](https://github.com/brynmrk/netblip/actions/runs/50699734966) passed 16/16 jobs and every step, 1,860 native tests, eight typed jobs, 288 documentation-file compilations, four registry SRI checks and all runtime/audit gates. Verified registry signature and SLSA v1 subject/source identity again; published pin and manifest 0.5.0, original tag unchanged at `c5b6c04715bd9b822a441e7468acf48779b439be`. [tracker #103 closed as completed](https://github.com/brynmrk/netblip/issues/103#issuecomment-7897458181) after full verification. No republish or version/tag change.
