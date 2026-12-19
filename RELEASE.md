# Release checklist

Current published version: v0.2.3. Next planned stable release: v0.3.0. This checklist does not authorize a release.

## Before release approval

- [ ] All release blockers in [ROADMAP.md](./ROADMAP.md) closed, including live provider validation #66 and documentation #70.
- [ ] Review final main SHA and successful CI: five Node/OS environments, native tests, packed candidate and published baseline, watch and Windows smoke, package/license and both audits.
- [ ] Review README, API options, example config, history compatibility, release notes and known limitations.
- [ ] Obtain explicit maintainer approval for version bump, tag and publication.

## Stable release only

The publish workflow accepts stable `vMAJOR.MINOR.PATCH` tags and requires a non-draft, non-prerelease GitHub release. Prerelease publication is intentionally unsupported until a separate dist-tag policy is approved. Stable publication explicitly targets `latest`; do not publish older releases to latest. Manual dispatch requires an explicit existing release tag and main as the workflow ref.

- [ ] Create a release-preparation PR updating package.json and package-lock.json consistently, and update release-specific README/roadmap text. Review and merge only with green CI.
- [ ] Verify the intended tag points to the approved main commit and the manifest/lock versions match; check the intended version is newer than npm latest and not already published.
- [ ] Create the stable GitHub release only after approval. Publishing the GitHub release triggers npm Trusted Publishing; no npm token is required.
- [ ] Inspect the publish workflow: tag/version checks, npm >=11.5.1, tests, package inspection and publish outcome. An already-published skip is not proof of a new publication.

## After publication

- [ ] Verify `npm view netblip@VERSION version --registry=https://registry.npmjs.org` and `npm view netblip dist-tags --json` (replace VERSION with the approved version).
- [ ] Inspect `npm view netblip@VERSION dist.attestations --json` and npm package provenance; confirm source repository, workflow and release commit match the approved release. Record the provenance/transparency link from publish output.
- [ ] Install the exact published version in a clean consumer, run CLI help and bounded local fixed/adaptive measurements as applicable, verify ESM imports and package contents. Update the pinned published baseline in the smoke harness only after verification.
- [ ] Record release evidence and close the milestone after verification. If publication fails or provenance/version is wrong, stop and investigate; do not automatically retag, republish or move dist-tags.

Live provider tests are separate from deterministic CI. Neither passing loopback tests nor signed provenance establishes real-world throughput accuracy.
