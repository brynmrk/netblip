# Release checklist

Release candidate: v0.3.0. Previous published baseline: v0.2.3. This checklist does not authorize merging, tagging or publishing. Check npm for current availability.

## Before release approval

- [x] All five release blockers (#66–70) in [ROADMAP.md](./ROADMAP.md) closed. Implementation CI and live validation evidence are linked there.
- [ ] Review final main SHA and successful CI: five Node/OS environments, native tests, packed candidate and published baseline, watch and Windows smoke, package/license and both audits.
- [ ] Review README, API options, example config, history compatibility, release notes and known limitations.
- [x] Maintainer approved preparing the v0.3.0 version-bump PR.
- [ ] Obtain separate explicit approval to merge the release PR and to tag/publish; verify post-merge CI before publication.

## Stable release only

The publish workflow accepts stable `vMAJOR.MINOR.PATCH` tags and requires a non-draft, non-prerelease GitHub release. Prerelease publication is intentionally unsupported until a separate dist-tag policy is approved. Stable publication explicitly targets `latest`; do not publish older releases to latest. Manual dispatch requires an explicit existing release tag and main as the workflow ref. The tag must point to the workflow source commit (for manual dispatch, the selected main commit), so a retry cannot publish a different checkout under misleading provenance. An unpublished version must be strictly newer than registry latest; unavailable or invalid registry metadata fails closed. An existing exact version is skipped without moving dist-tags.

- [ ] Review the release-preparation PR (manifest/lock, README, roadmap, changelog and release notes). Confirm green CI and Codex review before an approved merge. Keep the published smoke-test baseline pinned to v0.2.3 until v0.3.0 publication is verified.
- [ ] Verify the intended tag points to the approved main commit and the manifest/lock versions match; check the intended version is newer than npm latest and not already published.
- [ ] Create the stable GitHub release only after approval. Publishing the GitHub release triggers npm Trusted Publishing; no npm token is required.
- [ ] Inspect the publish workflow: tag/version checks, npm >=11.5.1, tests, package inspection and publish outcome. An already-published skip is not proof of a new publication.

## After publication

- [ ] Verify `npm view netblip@VERSION version --registry=https://registry.npmjs.org` and `npm view netblip dist-tags --json` (replace VERSION with the approved version).
- [ ] Inspect `npm view netblip@VERSION dist.attestations --json` and npm package provenance; confirm source repository, workflow and release commit match the approved release. Record the provenance/transparency link from publish output.
- [ ] Install the exact published version in a clean consumer with current npm (e.g. `npm install --ignore-scripts --save-exact netblip@VERSION --registry=https://registry.npmjs.org`). Run `npm audit signatures --registry=https://registry.npmjs.org` there and confirm the installed package has a verified registry signature and provenance attestation, not merely a successful exit. See [npm provenance verification](https://docs.npmjs.com/viewing-package-provenance/). Run CLI help and bounded local fixed/adaptive measurements as applicable, verify ESM imports and package contents. Update the pinned published baseline in the smoke harness only after verification.
- [ ] Record release evidence, update ROADMAP.md and contributing/release status to reflect verified publication, and close the milestone after verification. If publication fails or provenance/version is wrong, stop and investigate; do not automatically retag, republish or move dist-tags.

Live provider tests are separate from deterministic CI. Neither passing loopback tests nor signed provenance establishes real-world throughput accuracy.
