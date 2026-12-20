# Release checklist

Latest verified release: v0.4.0. This checklist records the completed v0.3.0 release; reset the checklist and obtain fresh maintainer approval for each subsequent release. Check npm for current availability.

For the published v0.4.0 connection-quality release, see [release-readiness and publication evidence](./docs/QUALITY_RELEASE_READINESS.md) and [v0.4.0 release notes](./RELEASE_NOTES_v0.4.0.md). Historical checked boxes below do not authorize or satisfy the next release.

## Before release approval

- [x] All five release blockers (#66–70) in [ROADMAP.md](./ROADMAP.md) closed. Implementation CI and live validation evidence are linked there.
- [x] Reviewed final main SHA and successful CI: five Node/OS environments, native tests, packed candidate and published baseline, watch and Windows smoke, package/license and both audits.
- [x] Reviewed README, API options, example config, history compatibility, release notes and known limitations (#70, #76).
- [x] Maintainer approved preparing the v0.3.0 version-bump PR.
- [x] Obtained separate explicit approvals to merge and publish; verified post-merge CI before publication.

## Stable release only

The publish workflow accepts stable `vMAJOR.MINOR.PATCH` tags and requires a non-draft, non-prerelease GitHub release. Prerelease publication is intentionally unsupported until a separate dist-tag policy is approved. Stable publication explicitly targets `latest`; do not publish older releases to latest. Manual dispatch requires an explicit existing release tag and main as the workflow ref. The tag must point to the workflow source commit (for manual dispatch, the selected main commit), so a retry cannot publish a different checkout under misleading provenance. An unpublished version must be strictly newer than registry latest; unavailable or invalid registry metadata fails closed. An existing exact version is skipped without moving dist-tags.

- [x] Reviewed release-preparation PR #76 (manifest/lock, README, roadmap, changelog and release notes), green CI and Codex review before approved merge. Kept the prior smoke baseline pinned until publication verification.
- [x] Verified intended tag points to approved main commit and manifest/lock versions match; preflight confirmed candidate newer than npm latest and not already published.
- [x] Created the stable GitHub release only after approval. Publishing the GitHub release triggers npm Trusted Publishing; no npm token is required.
- [x] Inspected the publish workflow: tag/version checks, npm >=11.5.1, tests, package inspection and publish outcome. An already-published skip is not proof of a new publication.

## After publication

- [x] Verified `npm view netblip@VERSION version --registry=https://registry.npmjs.org` and `npm view netblip dist-tags --json` (replace VERSION with the approved version).
- [x] Inspected `npm view netblip@VERSION dist.attestations --json` and npm package provenance; confirm source repository, workflow and release commit match the approved release. Record the provenance/transparency link from publish output.
- [x] Installed the exact published version in a clean consumer with current npm (e.g. `npm install --ignore-scripts --save-exact netblip@VERSION --registry=https://registry.npmjs.org`). Run `npm audit signatures --registry=https://registry.npmjs.org` there and confirm the installed package has a verified registry signature and provenance attestation, not merely a successful exit. See [npm provenance verification](https://docs.npmjs.com/viewing-package-provenance/). Run CLI help and bounded local fixed/adaptive measurements as applicable, verify ESM imports and package contents. The baseline is updated only after verification.
- [x] Recorded release evidence and reconciled roadmap, changelog and release status.
- [ ] Complete post-release baseline PR CI and review; close the GitHub milestone if one exists. If publication fails or provenance/version is wrong, stop and investigate; do not automatically retag, republish or move dist-tags.

Live provider tests are separate from deterministic CI. Neither passing loopback tests nor signed provenance establishes real-world throughput accuracy.

## v0.3.0 verification record

Published December 19, 2026 from commit `6cf7d55cdf1c4b1c21fa99e2482291ef52263d6f`. [Post-merge CI](https://github.com/brynmrk/netblip/actions/runs/50478450188) passed all eight checks (1060 tests); [Trusted Publishing](https://github.com/brynmrk/netblip/actions/runs/50479491593) passed 212/212 tests and published `netblip@0.3.0` with public access and `latest`. The maintainer independently confirmed npm `latest` and exact version, tarball SHA-1 `87be10d9e0eef121e52dd478d17950cda7479e08`, one verified registry signature and one verified provenance attestation with `npm audit signatures`, source repository `brynmrk/netblip`, workflow `.github/workflows/publish.yml`, tag `refs/tags/v0.3.0`, exact source SHA and [Sigstore log index 4486227360](https://search.sigstore.dev/?logIndex=4486227360). Clean residential Raspberry Pi ARM64 consumer (Node 24.24.0, npm 11.21.3): exact installation with no dependencies, license and help present, ESM exports and four bounded fixed/adaptive CLI/API loopback smoke checks passed. These are compatibility checks, not throughput accuracy evidence.

The baseline now tests both fixed and adaptive modes for the published package as well as the packed candidate. For future releases, repeat all checks above using the approved version, retain the previous baseline until independent verification, and never automatically retag or republish.

## v0.4.0 verification record

Published December 20, 2026 from commit `6fbab4c2d7ab83ef2d6419627e97a42f4426ecb5` ([v0.4.0 release](https://github.com/brynmrk/netblip/releases/tag/v0.4.0)). [PR #101 release acceptance](https://github.com/brynmrk/netblip/pull/101#issuecomment-7880917181): exact-head CI 9/9, clean Codex review, post-merge [CI 50583989588](https://github.com/brynmrk/netblip/actions/runs/50583989588) 8/8, 372 tests per environment / 1860 total, all regression and smoke gates and both audits passed. [Trusted Publishing 50585223014](https://github.com/brynmrk/netblip/actions/runs/50585223014) passed 372/372 tests and published with public access and latest. [Independent publication acceptance](https://github.com/brynmrk/netblip/pull/101#issuecomment-7881173707): maintainer verified registry exact version and latest 0.4.0, 23 files, SHA-1 `01369968d96b4f1a6c158345fe4a792dc163d740`, SHA-512 `bd02a78d5a1c484f79626ddc6e7ba46c1731b1c574fa24c7188441374a20b361c8e1cac761795c0547101b3a72900df0d80f09f52a1797bb7407304466fd8e09`, one package with verified registry signature and verified SLSA v1 attestation (npm 11.21.3), exact artifact subject `pkg:npm/netblip@0.4.0`, repository `brynmrk/netblip`, workflow `.github/workflows/publish.yml`, tag `refs/tags/v0.4.0`, source SHA above, invocation run 50585223014 attempt 1 and [Sigstore log index 4503915968](https://search.sigstore.dev/?logIndex=4503915968). Clean exact install, zero external dependencies, zero reported vulnerabilities; checksum-verified registry tarball passed the isolated Linux Node 24.24.0 consumer harness (fixed/adaptive/quality-enabled and invalid-quality CLI/API, help, history/import/export/license checks). This is compatibility evidence, not a new live throughput validation.

[Finalization PR #102](https://github.com/brynmrk/netblip/pull/102) advanced the published smoke baseline to v0.4.0 and exercised quality-enabled/invalid quality paths on both candidate and baseline. [Final acceptance](https://github.com/brynmrk/netblip/pull/102#issuecomment-7883551581) and [post-merge CI 50603061121](https://github.com/brynmrk/netblip/actions/runs/50603061121) supersede the prior pending snapshot. The version and release tag are unchanged.

## v0.5.0 readiness and release checklist (preparation authorized)

See [TypeScript release-readiness audit](./docs/TYPESCRIPT_RELEASE_READINESS.md) and [tracker #103](https://github.com/brynmrk/netblip/issues/103). The published v0.4.0 package does not contain declarations. This release-preparation candidate is version 0.5.0. Preparation is authorized; merge, tag and publication are not. Do not reuse the completed historical checkboxes as v0.5.0 approval.

- [x] [Accept #110](https://github.com/brynmrk/netblip/issues/110#issuecomment-7896163437) through reviewed PR and exact [post-merge CI 50690851726](https://github.com/brynmrk/netblip/actions/runs/50690851726); #103 7/7 readiness at `d5021b9fde77632e55fc6c4919d88a13c9c75ce9`. Maintainer separately authorized v0.5.0 release preparation.
- [x] Read-only registry and tag preflight for preparation: [CI 50691771551, package validation job 156420489984](https://github.com/brynmrk/netblip/actions/runs/50691771551/job/156420489984) retrieved official npm registry metadata at 2026-12-20T22:59:19.216Z; latest 0.4.0, candidate 0.5.0 absent and newer. Exact Git ref v0.5.0 not found; v0.4.0 tag unchanged. Temporary preflight workflow step removed from final release tree. No registry writes.
- [ ] Before publication, repeat registry/tag preflight and verify current Trusted Publisher configuration (private npm settings not independently inspected during preparation). Stop on unexpected state.
- [x] Prepare separate [release PR #118](https://github.com/brynmrk/netblip/pull/118): synchronize manifest/root lock versions, changelog, release notes, README, roadmap, typed usage and tarball install instructions with the intended release. Preserve the v0.4.0 runtime-only smoke baseline and both compiler pins. Verify exact inventory after any documentation change. Do not move the baseline in the release PR.
- [ ] Require full exact-head CI (12 jobs including all typed/documentation checks), title, AI scan and clean exact-head Codex review; obtain explicit merge approval. Verify exact merged main/tree and successful full CI before requesting publication authorization.
- [ ] Obtain separate tag/publication approval. Create stable tag/release at approved main only, verify source/version alignment and inspect Trusted Publishing run; no npm token. Existing-version skip is not publication evidence. Never publish on red or missing full CI: publish.yml itself only reruns native tests and package dry-run, not the full matrix.
- [ ] Independently verify registry latest/exact version, checksum and package inventory including declarations/LICENSE, root ESM identity/blocked deep imports, zero runtime dependencies, CLI/API loopback behavior, registry signature and provenance (exact repository/workflow/tag/SHA/run/artifact). Compile actual registry-installed declarations and representative documentation examples with the accepted strict pinned matrix, not a local tarball substitution. Record results; do not equate compatibility with live accuracy.
- [ ] Only after independent verification, separately review baseline advancement: update published version AND expected published inventory/metadata/type behavior, preserving exact prior v0.4.0 evidence. Reconcile release status and tracker; no automatic retag or republish on failure.
