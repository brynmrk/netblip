# Connection quality live and native validation (#86)

Development only. This is a compatibility and resource-lifecycle gate, **not** an accuracy benchmark or a guarantee of leak-free operation. Quality is adaptive-only and opt-in. Never run these public-network checks in ordinary CI, on metered links without consent, or as a release publication step.

## Run exact candidate

On GitHub: open **Actions → Live provider validation → Run workflow**, select branch `test/86-quality-validation` (or main after merge). The existing manual workflow executes Node 18 and 24 on Ubuntu; its triggers, permissions and five-minute job cap are unchanged. For manual dispatch the existing script selects the new quality suite. Direct invocation of the old script (or `--legacy`) keeps the historical v0.3.0 validator. No automatic public-network calls are added to the regular test workflow.

On a residential ARM64 machine, from a clean checkout of the candidate commit, with Node 18 and then Node 24:

```sh
git fetch origin
git switch --detach origin/test/86-quality-validation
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

Candidate CI, exact-head Codex, datacenter Node 18/24, residential ARM64 Node 18/24 and post-merge CI must be recorded separately with exact commit/run identifiers. No live result claimed until logs exist. Natural provider fallback, absent loaded window, provider rejection/timeout or resource failures must be reported honestly, not counted as actual provider passes. If an environment is unavailable, document limitations and obtain explicit acceptance before closing #86. No version bump, tag or publication.
