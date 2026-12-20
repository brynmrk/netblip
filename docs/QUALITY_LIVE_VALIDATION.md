# Connection quality live and native validation (#86)

Development only. This is a compatibility and resource-lifecycle gate, **not** an accuracy benchmark or a guarantee of leak-free operation. Quality is adaptive-only and opt-in. Never run these public-network checks in ordinary CI, on metered links without consent, or as a release publication step.

## Run validation or reproduce the reviewed candidate

On GitHub: open **Actions → Live provider validation → Run workflow**, select main for a new manual validation. The historical reviewed candidate was `test/86-quality-validation` at `180d543538d8703f74683d8f99f941dcfd27d1b4`; its branch may be deleted after merge. The existing manual workflow executes Node 18 and 24 on Ubuntu; its triggers, permissions and five-minute job cap are unchanged. For manual dispatch the existing script selects the new quality suite. Direct invocation of the old script (or `--legacy`) keeps the historical v0.3.0 validator. No automatic public-network calls are added to the regular test workflow.

On a residential ARM64 machine, from a clean checkout, with Node 18 and then Node 24. The exact reviewed candidate is the first checkout below; for a new run against the accepted squash commit use the second checkout instead. Evidence belongs to the commit actually tested. If the historical PR commit is not locally available, fetch `refs/pull/97/head` first.

```sh
git fetch origin
git switch --detach 180d543538d8703f74683d8f99f941dcfd27d1b4
# Alternatively, test the accepted main commit (a different SHA):
# git switch --detach 281772a2c0d57656182d47677c85e41c6158761c
git rev-parse HEAD
node --version
node scripts/live-quality-smoke.mjs --live --residential | tee quality-live-node-$(node -p 'process.versions.node.split(".")[0]').jsonl
```

Use a shell with `set -o pipefail` (bash) so an inconclusive/failed exit is not masked by tee. The runner records exact SHA, Node/platform/architecture and self-reported environment; it rejects tracked checkout changes. No credential, IP, URL, raw samples, headers, body, stack trace or arbitrary error message should appear in the JSONL. Review logs before sharing. An environment label is a statement of provenance, not proof of access type.

## Bounds and interpretation

Full live measurement: 1.5 s per load stage, no warmup, 2 MiB accepted download, 2 MiB attempted upload, 256 KiB max upload probe, 3 idle attempts, 100 ms loaded interval, 1 s probe timeout, 8 probes per load stage. Provider timeout 12 s, latency/download/upload hard timeout 6 s each. One case per scenario, no automatic retry by the harness. 280 fetch dispatches per case (native upload independently bounded by the adaptive implementation), 2 MiB per discovery document, 180 s global process watchdog. Application limits are not wire-byte limits; buffering, headers, discovery, aborted traffic, retries inside provider discovery and transport overhead can exceed payload counts. Maximum full-run throughput budget is 4 MiB. Seven live/injected scenarios plus four local native checks. No history saves except the cancellation assertion against a temporary file; token cache/config isolated and removed.

| Case | Evidence |
| --- | --- |
| Cloudflare quality | Built-in HEAD identity, result schema, counts and path relation |
| Fast quality | Real CDN strict range, same observer across phases, Cloudflare upload relation; natural fallback is inconclusive for actual Fast |
| Forced fallback | Inject discovery 503, then live Cloudflare measurement |
| Custom short download | Explicit custom categories, one-byte cap, no eligible loaded observations |
| Loaded probe failure | Inject 503 only during loaded download, validate throughput result and no successful loaded observations; no eligible window is inconclusive |
| Provider hard timeout | Inject abort-aware stalled discovery, same timeout error and no external request |
| Live cancellation | Abort on first throughput fetch; no partial history |
| Native repeated short load | Four runs in ordinary CI / eight in manual validation; native HTTP, byte cap, request counts, parent abort-listener cleanup, sample insufficiency |
| Native cancellation | Native server sends first chunk, stalls, and cancels during a real loaded HEAD; drain both response lanes; no next stage or history |
| Native deadline parity | Enabled and disabled native stalled idle probes use identical 250 ms hard timeout; allow coarse CI scheduling slack, assert error code |
| Native upload acknowledgement window | Native body receipt then delayed acknowledgement; no continuing probe dispatch during the observed late wait |

The harness observes fetch dispatch and response statuses; it checks exact in-memory observer identity and strict options, with a quiet period after each run. Native server observes requests/responses and connection closure; deterministic contract tests remain authoritative for precise half-open boundaries, upload local finish, late noncooperative cleanup and timer ownership. Server receipt is not the local finish timestamp. `getActiveResourcesInfo()`, RSS, heap, external and ArrayBuffer sizes are empirical snapshots, not strict universal memory thresholds. Native fetch pools may retain idle sockets; the test explicitly closes the server sockets after measuring them. No claim that all client sockets/timers are zero or that four/eight repeats prove absence of leaks.

## Acceptance evidence

Baseline main `3e93c3fbb64396199ea161500652486216e2f833`: [post-merge CI 50576872017](https://github.com/brynmrk/netblip/actions/runs/50576872017), 8 checks, 1815 tests, 180 prior audit regressions, 10 installs, 40 legacy CLI/API, 10 legacy help, 20 quality CLI/API, 5 quality help, 10 quality watch integration, 5 native watch, 2 Windows timeout, 5 stalled-CDN environments, both audits and license. Published baseline pinned 0.3.0.

### Accepted evidence (#86 closed)

[Final acceptance](https://github.com/brynmrk/netblip/issues/86#issuecomment-7880244186), exact reviewed candidate `180d543538d8703f74683d8f99f941dcfd27d1b4` (PR #97), [CI 50577781126](https://github.com/brynmrk/netblip/actions/runs/50577781126), [title validation](https://github.com/brynmrk/netblip/actions/runs/50577781123), [Codex receipt](https://github.com/brynmrk/netblip/pull/97#issuecomment-7880088616) without findings or unresolved threads. [Manual workflow 50578667748](https://github.com/brynmrk/netblip/actions/runs/50578667748) passed both x64 jobs; residential results are maintainer-supplied ARM64 terminal JSONL, not hosted CI.

| Environment | Runtime | Cases | Cloudflare idle avg ms | Fast idle avg ms | Fast upload avg/delta ms | Native deadline disabled/enabled ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Residential ARM64 | 18.20.8 | [11/11](https://github.com/brynmrk/netblip/issues/86#issuecomment-7880123915) | 158.24 | 17.76 | 9.05 / -8.70 | 252 / 253 |
| Residential ARM64 | 24.24.0 | [11/11](https://github.com/brynmrk/netblip/issues/86#issuecomment-7880098693) | 190.56 | 17.23 | 10.82 / -6.41 | 251 / 252 |
| GitHub Ubuntu x64 | 18.20.8 | [11/11](https://github.com/brynmrk/netblip/actions/runs/50578667748) | 66.06 | 11.69 | 6.45 / -5.24 | 251 / 251 |
| GitHub Ubuntu x64 | 24.24.0 | [11/11](https://github.com/brynmrk/netblip/actions/runs/50578667748) | 72.35 | 12.90 | 6.04 / -6.86 | 251 / 251 |

44/44 scenarios, zero failed/inconclusive, zero rejected/post-result dispatches in the observed quiet periods, zero pending server responses, zero remaining server sockets after explicit cleanup. Fast actually resolved in every environment; range probes returned 206. Forced fallback, injected loaded 503, provider stall, cancellation without partial history and native delayed acknowledgement all passed. All observed built-in download-loaded phases were insufficient under these short budgets; Fast upload-loaded phases had valid observations, with cross-provider path labels. Cloudflare upload was insufficient except residential Node 18; there is no accuracy or link-saturation claim. Earlier Fast discovery timeouts (#66) were not reproduced in these runs; root cause remains unconfirmed.

| Resource snapshot, eight native repeats | RSS before → after close (bytes) | Heap before → after close (bytes) | Idle server sockets during samples / after close |
| --- | --- | --- | --- |
| Residential Node 18 | 96223232 → 89915392 | 11534504 → 9620168 | 1 / 0 |
| Residential Node 24 | 103907328 → 100614144 | 15548696 → 13398328 | 0 / 0 |
| Datacenter Node 18 | 99176448 → 100372480 | 12674904 → 13755688 | 1 / 0 |
| Datacenter Node 24 | 105414656 → 107933696 | 14467872 → 17619360 | 0 / 0 |

These snapshots include normal runtime/GC behavior; positive or negative memory changes are not proof of a leak or leak freedom. Resource counters include fixture and watchdog, and pooled connections are allowed. [Full sanitized evidence](https://github.com/brynmrk/netblip/issues/86#issuecomment-7880182022).

Merged implementation `281772a2c0d57656182d47677c85e41c6158761c`: [post-merge CI 50578894003](https://github.com/brynmrk/netblip/actions/runs/50578894003), 8/8 checks, 1840/1840 tests (368 each across five environments), 25 resource/validator and 180 prior audit regression executions, 10 quality watch integrations, 10 installations, 40 legacy CLI/API, 10 help, 20 packed quality CLI/API, 5 quality help, 5 native watch, 2 Windows timeout, 5 stalled-CDN environments, license and both audits (zero reported vulnerabilities). Candidate 9/9 required checks; optional live PR trigger skipped by design, manual workflow separately green. Live results attach to reviewed candidate SHA; post-merge deterministic CI attaches to exact main SHA, not a claim of rerunning live on main.

For future validation, record candidate and post-merge SHA separately. Natural fallback, absent loaded window in the injected-failure case, rejection/timeouts and resource failures must be reported honestly. No version bump, tag or publication here.
