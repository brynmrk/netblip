# Release checklist

Latest verified release: v0.3.0. This checklist records the completed v0.3.0 release; reset the checklist and obtain fresh maintainer approval for each subsequent release. Check npm for current availability.

For the unpublished v0.4.0 connection-quality candidate, use the separate [release-readiness evidence and separate release checklist](./docs/QUALITY_RELEASE_READINESS.md). The [v0.4.0 candidate notes](./RELEASE_NOTES_v0.4.0.md) are not a publication announcement. Historical checked boxes below do not authorize or satisfy the next release.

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
