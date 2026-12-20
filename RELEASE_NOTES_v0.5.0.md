# NetBlip v0.5.0 — Library and developer experience

**Release candidate — preparation authorized, publication pending.** Published v0.4.0 remains the independently verified runtime-only baseline. These notes describe the planned stable v0.5.0 artifact, not a completed publication or provenance claim.

## Highlights

- First-party handwritten TypeScript declarations for the root ESM entry: named and default imports, options/progress, fixed/adaptive and connection-quality results, structured errors, raw history and typed trends.
- Stable example JSON uses supported configuration keys and actual runtime defaults; no secrets, callbacks or signals in JSON.
- Compile-checked [typed usage guide](./docs/TYPESCRIPT_USAGE.md) and [connection quality examples](./docs/CONNECTION_QUALITY.md).
- Strict installed-package compiler gates on Ubuntu and Windows, TypeScript 5.9.3 and 7.1.2, Node16/NodeNext/Bundler resolution; emitted ESM tested on Node 18 and 24.

## Installation and migration

Until publication is independently verified, pack the reviewed v0.5.0 checkout with `npm pack --ignore-scripts` and install the resulting `netblip-0.5.0.tgz` into a separate ESM consumer. After verification, install the exact registry version:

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

The release PR must pass the same gates at candidate version 0.5.0 while retaining the exact published 0.4.0 baseline. Separate merge authorization, exact post-merge CI, tag/publication approval, registry signature/provenance and actual published typed consumer verification remain mandatory. See [readiness audit](./docs/TYPESCRIPT_RELEASE_READINESS.md) and [release checklist](./RELEASE.md).
