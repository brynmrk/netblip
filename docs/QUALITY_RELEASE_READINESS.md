# v0.4.0 connection quality — release readiness (#87)

**Unpublished development candidate.** Last verified registry release is [v0.3.0](https://www.npmjs.com/package/netblip/v/0.3.0), not v0.4.0. This document consolidates accepted evidence and prepares a checklist only. It is not permission to bump, merge a release-preparation PR, tag, publish or alter dist-tags. #87 itself remains open until exact-head review, CI and post-merge acceptance are recorded on the issue.

## Accepted implementation evidence

Each row links the final issue acceptance record (including CI/packed/audit counts), reviewed PR head and Codex receipt, exact merged main and post-merge run. Prior review findings were resolved before merge. Totals are test executions across five environments, not unique test cases.

| Issue | PR | Reviewed head / receipt | Main commit | Post-merge CI | Tests |
| --- | --- | --- | --- | --- | ---: |
| [#78 closed](https://github.com/brynmrk/netblip/issues/78#issuecomment-7869653778) | [#89](https://github.com/brynmrk/netblip/pull/89) | [`ce8290597f23f1b24e14cd7de185f14d45e904b2`](https://github.com/brynmrk/netblip/pull/89/commits/ce8290597f23f1b24e14cd7de185f14d45e904b2) · [Codex](https://github.com/brynmrk/netblip/pull/89#issuecomment-7869032661) | `b41663738001c1c04c0d93a8e7eca8c3f9ba4c23` | [50504484346](https://github.com/brynmrk/netblip/actions/runs/50504484346) | 1060 |
| [#79 closed](https://github.com/brynmrk/netblip/issues/79#issuecomment-7870073874) | [#90](https://github.com/brynmrk/netblip/pull/90) | [`558134f65ab738ecd4d4696555add4a2d46cb358`](https://github.com/brynmrk/netblip/pull/90/commits/558134f65ab738ecd4d4696555add4a2d46cb358) · [Codex](https://github.com/brynmrk/netblip/pull/90#issuecomment-7869982138) | `54e3d3c9044b608ba651838bd80d564ae3ee9be8` | [50507302006](https://github.com/brynmrk/netblip/actions/runs/50507302006) | 1140 |
| [#80 closed](https://github.com/brynmrk/netblip/issues/80#issuecomment-7870370847) | [#91](https://github.com/brynmrk/netblip/pull/91) | [`85f8ed6b4a89ccc3b2506d763a72327d6b891aa8`](https://github.com/brynmrk/netblip/pull/91/commits/85f8ed6b4a89ccc3b2506d763a72327d6b891aa8) · [Codex](https://github.com/brynmrk/netblip/pull/91#issuecomment-7870233729) | `b5593fe739cbde1ee68dff40ecffc9536a1b6ded` | [50509406091](https://github.com/brynmrk/netblip/actions/runs/50509406091) | 1245 |
| [#81 closed](https://github.com/brynmrk/netblip/issues/81#issuecomment-7870662157) | [#92](https://github.com/brynmrk/netblip/pull/92) | [`4d65e5c62f27ce7c9ca5e13c2d81fbdbfbfd08b4`](https://github.com/brynmrk/netblip/pull/92/commits/4d65e5c62f27ce7c9ca5e13c2d81fbdbfbfd08b4) · [Codex](https://github.com/brynmrk/netblip/pull/92#issuecomment-7870600095) | `ac4eea5b8fc1905cd933ffa97fc3a0782c3037ad` | [50511411591](https://github.com/brynmrk/netblip/actions/runs/50511411591) | 1340 |
| [#82 closed](https://github.com/brynmrk/netblip/issues/82#issuecomment-7870944753) | [#93](https://github.com/brynmrk/netblip/pull/93) | [`ede3663de3184ce97fdfb5d53f94b9ba7d173058`](https://github.com/brynmrk/netblip/pull/93/commits/ede3663de3184ce97fdfb5d53f94b9ba7d173058) · [Codex](https://github.com/brynmrk/netblip/pull/93#issuecomment-7870824741) | `c44a4d1904c6638229973a1bf85e013f8c2b7480` | [50513098665](https://github.com/brynmrk/netblip/actions/runs/50513098665) | 1440 |
| [#83 closed](https://github.com/brynmrk/netblip/issues/83#issuecomment-7879370785) | [#94](https://github.com/brynmrk/netblip/pull/94) | [`b60f0df77c245f70476cacfc687e3a274bc0305f`](https://github.com/brynmrk/netblip/pull/94/commits/b60f0df77c245f70476cacfc687e3a274bc0305f) · [Codex](https://github.com/brynmrk/netblip/pull/94#issuecomment-7879091602) | `efc57de3a2c0b7495b16a81a3c88e570b1d4f2e5` | [50572637033](https://github.com/brynmrk/netblip/actions/runs/50572637033) | 1580 |
| [#84 closed](https://github.com/brynmrk/netblip/issues/84#issuecomment-7879724590) | [#95](https://github.com/brynmrk/netblip/pull/95) | [`36496d61f2e01d0f273990057eb3f94f7850d4ca`](https://github.com/brynmrk/netblip/pull/95/commits/36496d61f2e01d0f273990057eb3f94f7850d4ca) · [Codex](https://github.com/brynmrk/netblip/pull/95#issuecomment-7879667846) | `139f1f0b720bf1ce558c0bc8508079f64e86adf3` | [50575337733](https://github.com/brynmrk/netblip/actions/runs/50575337733) | 1700 |
| [#85 closed](https://github.com/brynmrk/netblip/issues/85#issuecomment-7879985855) | [#96](https://github.com/brynmrk/netblip/pull/96) | [`5caf1db65a771d0591931a52abf82ecc8b331ab1`](https://github.com/brynmrk/netblip/pull/96/commits/5caf1db65a771d0591931a52abf82ecc8b331ab1) · [Codex](https://github.com/brynmrk/netblip/pull/96#issuecomment-7879869013) | `3e93c3fbb64396199ea161500652486216e2f833` | [50576872017](https://github.com/brynmrk/netblip/actions/runs/50576872017) | 1815 |
| [#86 closed](https://github.com/brynmrk/netblip/issues/86#issuecomment-7880244186) | [#97](https://github.com/brynmrk/netblip/pull/97) | [`180d543538d8703f74683d8f99f941dcfd27d1b4`](https://github.com/brynmrk/netblip/pull/97/commits/180d543538d8703f74683d8f99f941dcfd27d1b4) · [Codex](https://github.com/brynmrk/netblip/pull/97#issuecomment-7880088616) | `281772a2c0d57656182d47677c85e41c6158761c` | [50578894003](https://github.com/brynmrk/netblip/actions/runs/50578894003) | 1840 |

Baseline before quality: [PR #77 finalization](https://github.com/brynmrk/netblip/pull/77#issuecomment-7866102969), main `a1591e8d9fe6df5810046978ba0185d222c560ea`, [CI 50481078769](https://github.com/brynmrk/netblip/actions/runs/50481078769), 1060 test executions. Last verified published v0.3.0 source `6cf7d55cdf1c4b1c21fa99e2482291ef52263d6f`, [Trusted Publishing 50479491593](https://github.com/brynmrk/netblip/actions/runs/50479491593); maintainer verified exact package, latest, registry signature and provenance (see [RELEASE.md](../RELEASE.md)). The pinned baseline remains v0.3.0 until a new publication is separately verified; this is not a new registry lookup.

Latest accepted implementation main `281772a2c0d57656182d47677c85e41c6158761c`: [CI 50578894003](https://github.com/brynmrk/netblip/actions/runs/50578894003) and candidate [CI 50577781126](https://github.com/brynmrk/netblip/actions/runs/50577781126), [PR title check](https://github.com/brynmrk/netblip/actions/runs/50577781123), [exact-head Codex](https://github.com/brynmrk/netblip/pull/97#issuecomment-7880088616). All package and lock versions 0.3.0, exports remain package root only, zero external runtime and development dependencies, unchanged release workflow. Latest accepted CI counts:

| Gate | Verified count |
| --- | ---: |
| Post-merge / candidate required checks | 8 / 9 |
| Ubuntu 18/22/24 and Windows 18/24 | 368 tests each / 1840 total |
| Failure/skipped/cancelled/todo | 0 each |
| Prior audit/P2 regressions | 180 |
| New native resource/validator regressions | 25 |
| Quality watch integrations | 10 |
| Packed candidate / pinned published installs | 5 / 5 |
| Legacy CLI / API fixed+adaptive measurements | 20 / 20 |
| Legacy help | 10 |
| Packed quality enabled CLI/API + invalid CLI/API | 20 total (5 each) |
| Quality help | 5 |
| Windows timeout tree cleanup | 2 |
| Stalled-CDN regression environments | 5 |
| Native watch smoke | 5 |
| Package/LICENSE | passed |
| Security audits | 2 (zero reported vulnerabilities) |

Audit counts are executions, included within the test total: 10 harness P2, 20 latency audit, 45 scheduler, 30 upload, 25 numerical, 30 integration, 20 history = 180 prior; 25 resource/validator new = 205 combined. Regression gates retain the packed published fixed/adaptive baseline and the candidate fixed/adaptive and quality paths.

## Live and empirical resource evidence

Exact reviewed head `180d543538d8703f74683d8f99f941dcfd27d1b4` (not the squash SHA): [manual datacenter run 50578667748](https://github.com/brynmrk/netblip/actions/runs/50578667748), Node 18 and 24 on Ubuntu x64, each 11/11; residential ARM64 [Node 18](https://github.com/brynmrk/netblip/issues/86#issuecomment-7880123915) and [Node 24](https://github.com/brynmrk/netblip/issues/86#issuecomment-7880098693), each 11/11 user-supplied terminal records. Total 44/44 live/injected/native cases, none failed/inconclusive. See [live validation](./QUALITY_LIVE_VALIDATION.md) for exact settings, timing, resource snapshots, and limitations. Candidate live tests were explicit and budgeted; regular CI is deterministic/loopback plus existing package/registry gates. No additional live run claimed on the squash commit.

All actual Fast selection, strict 206, forced fallback, one-byte short-load, injected loaded failures, provider timeout, cancellation/no-history and native checks passed. Loaded download samples were insufficient in these bounded live runs; not a product error. Quality adds probe overhead, which may affect results; no saturated-link, loss, letter-grade, universal bufferbloat or accuracy claim. No new unresolved provider failure observed; earlier Fast discovery timeout root cause remains unknown. Resource snapshots do not prove absence of leaks; idle fetch pools can retain sockets and memory varies with runtime/GC. Node 18/24 observed native hard deadlines remained comparable; precise boundaries covered by deterministic regressions.

## Documentation and compatibility audit

- [README](../README.md): separates registry and checkout usage, candidate API/CLI/config fields, budgets, interpretation, history and watch. [Config example](../netblip.config.example.json) matches defaults and keeps fixed/disabled. Effective upload probe cap is clamped by the upload budget; CLI help/history/clear still validate config.
- [Quality documentation](./CONNECTION_QUALITY.md) and [contract](./CONNECTION_QUALITY_CONTRACT.md): strict probe protocol, half-open active windows, nearest-rank percentiles, MAD, signed same-run delta and statuses, separate payload/request budgets and failure behavior.
- [History/watch](./CONNECTION_QUALITY.md#history-and-watch): legacy fixed and adaptive-v1 formats preserved; recognized v2 cohorts add equal-run means and valid counts; Fast/custom v2 singleton, unknown/malformed isolated, no migration or coercion to zero. Older readers cannot produce v2 quality trends; preserve a backup if downgrading. Failed/cancelled/partial results do not append history. Watch runs sequentially, selects cohort before last five and retains download-only alerts.
- Package files allowlist is unchanged; README is self-contained for core usage and links to repository docs. No newly shipped scripts or exports, no dependencies or workflow edits. Source checkout examples deliberately avoid unversioned registry CLI for candidate-only flags.
- [Roadmap](../ROADMAP.md), [changelog](../CHANGELOG.md) and [RELEASE.md](../RELEASE.md) explicitly distinguish accepted implementation, unreleased changes and future approval.

## #87 completion gates

- [x] #78–86 closed and exact evidence consolidated above.
- [x] Documentation reconciled with accepted implementation; release actions deliberately excluded.
- [ ] Exact-head #87 PR review and all required CI (including package and baseline) verified; record evidence on #87.
- [ ] Authorized squash merge, exact resulting main CI verified; record acceptance and close #87. GitHub issue state is authoritative; the checked implementation evidence above does not imply #87 closure.

## Separate release preparation — not authorized by #87

All boxes below are intentionally unchecked. Repeat relevant checks at the actual release commit; historical evidence does not automatically satisfy a new release gate.

- [ ] Obtain explicit maintainer approval to prepare v0.4.0 only after #87 accepted. Confirm current npm latest/versions and intended stable version; fail closed on unavailable or invalid metadata.
- [ ] Open a separate release-preparation PR: synchronize manifest and both lock versions, update version-specific README/roadmap/changelog and release notes, review package contents. Keep the published v0.3.0 baseline pinned.
- [ ] Obtain exact-head clean review and all required CI; verify candidate fixed/adaptive/quality CLI/API/help, both audits, license, Windows cleanup and watch; obtain separate merge authorization.
- [ ] Verify exact merged main CI, clean working tree, matching package/lock versions, expected export and package contents, no unintended dependencies; assess whether changes since live-tested SHA require fresh bounded live evidence.
- [ ] Obtain separate explicit publication approval. Preflight confirms intended stable release not already published, newer than registry latest and tag absent or correct; verify tag/source commit and stable non-draft non-prerelease GitHub release. Creating/publishing a GitHub release triggers Trusted Publishing; do not do it during readiness.
- [ ] Inspect actual publish workflow: correct source SHA/tag, Node/npm OIDC requirements, tests, package inspection and npm publish result. Existing-version skip is not a new publication. Do not automatically retag, retry a different commit or move dist-tags.
- [ ] Independently verify registry exact version and latest, provenance/attestations matching source repo, workflow, release commit and tag; record signature and Sigstore evidence. Install exact published version in clean consumer with current npm, run npm audit signatures and bounded local CLI/API checks (fixed/adaptive/quality as applicable); verify help, license, imports and package contents.
- [ ] Only after independent publication/consumer verification, open separate baseline-update/finalization PR and record release evidence; verify CI/review/post-merge, reconcile roadmap/milestone status.

See [RELEASE.md](../RELEASE.md) for the existing stable-only workflow policy. None of the future steps above is executed by this document.
