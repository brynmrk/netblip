# Contributing to NetBlip

Contributions to the CLI, library, tests and documentation are welcome. See the [roadmap](./ROADMAP.md) for planned work.

All participants are expected to follow the [Code of Conduct](./CODE_OF_CONDUCT.md). Report conduct concerns privately using the contact listed there; report security vulnerabilities through the security policy instead.

## Before starting

Search [existing issues](https://github.com/brynmrk/netblip/issues) and use the [issue forms](https://github.com/brynmrk/netblip/issues/new/choose) for bugs, features and measurement accuracy reports. Discuss substantial API, provider or measurement changes in an issue before implementing them. Report vulnerabilities privately using the [security policy](./SECURITY.md), not public issues.

## Development setup

Fork the repository if you do not have write access, clone your fork (or the upstream repository if authorized), and create a branch from the latest upstream main.

```bash
git clone https://github.com/YOUR-USERNAME/netblip.git
cd netblip
git switch -c fix/short-description
npm ci
npm test
```

Replace YOUR-USERNAME with your GitHub username for a fork. The project uses Node.js ESM and Node.js native test runner. CI tests Node.js 18, 22 and 24; use a maintained Node.js release for local development where possible.

Run tests in watch mode with `npm run test:watch`. To exercise the local CLI, use `node bin/cli.js --help` or `node bin/cli.js --only latency`. Live measurements use network bandwidth and contact external providers.

## Implementation expectations

- Keep changes focused and follow existing code conventions.
- Preserve zero runtime dependencies unless a dependency is explicitly justified and agreed upon.
- Add regression tests for fixes and coverage for new behavior. Prefer deterministic mocked network responses over live provider calls in automated tests.
- Preserve timeout, cancellation, provider fallback, partial-stage and configuration behavior unless an intentional change is documented.
- For measurement changes, explain the methodology, units, provider, network conditions and limitations. HTTP latency is not ICMP ping.
- Update README examples and API documentation when behavior changes; update the roadmap when milestone scope changes.
- Never commit credentials, private endpoint URLs or sensitive network data.

## Pull requests

1. Push your branch and open a PR targeting `main`.
2. Use a Conventional Commit title: `type(scope)!: description` (scope and breaking-change marker `!` are optional). Allowed types: `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style`, `test`. Use lowercase types, a single space after the colon, and a nonempty description. Scopes start with an ASCII letter or digit and may contain letters, digits, dots, underscores, slashes and hyphens. Examples: `fix: handle provider timeout`, `feat(api): add adaptive sampling`, `feat!: change defaults`.
3. Complete the PR template. Link the issue with `Closes #123` only when the PR fully resolves it; otherwise use `Refs #123`.
4. Describe validation, compatibility implications and any breaking changes.
5. Ensure the Node.js test matrix, required aggregate check and Conventional PR title check pass. External contributor workflows may require maintainer approval.
6. Address review feedback, resolve conversations and update the branch when required.

The maintainer reviews contributions and decides when they are ready. Changes enter main through pull requests and squash merges. Use the validated PR title as the squash commit subject; preserve breaking-change details in the commit body when applicable. A passing test suite alone does not establish real-world measurement accuracy.

## Issue triage

Maintainers classify issues after reviewing scope and reproducibility. Preserve existing labels and use the following conventions:

| Dimension | Labels | Usage |
| --- | --- | --- |
| Type | `bug`, `enhancement`, `documentation`, `question`, `type: maintenance`, `type: tracking` | Primary purpose; add a second type only when useful. |
| Priority | `priority: p0`, `priority: p1`, `priority: p2` | P0: urgent or prerequisite; P1: planned work; P2: lower-priority improvements. Assign after triage, not by default. |
| Area | `area: governance`, `area: ci`, `area: cli`, `area: api`, `area: measurement`, `area: providers` | Affected subsystem; create additional area labels only when needed. |
| Status | `status: needs verification`, `status: needs reproduction`, `status: blocked` | Temporary actionable states; remove when resolved. Open/closed state and linked PRs track completion. |
| Community | `good first issue`, `help wanted` | Suitable newcomer work or contributions requested. |

Keep existing `dependencies` and `javascript` labels for dependency automation; retain `duplicate`, `invalid` and `wontfix` for dispositions. Do not create version labels.

Use GitHub release milestones for explicitly scheduled product work, following [ROADMAP.md](./ROADMAP.md). Consult the roadmap and npm registry for the published version and next target; release-preparation changes do not establish publication. Assign a release milestone only when scope is agreed, and close it after publication and verification, not merely after merging code. Repository governance is tracked separately in [#26](https://github.com/brynmrk/netblip/issues/26) and does not require an npm release milestone.

Issue forms can apply a default type or area label; maintainers refine classifications during triage. Do not assign priority automatically based on a reporter's choice.

## Releases

The maintainer coordinates version bumps, release notes and tags according to the roadmap. Do not bump the package version or publish npm packages in ordinary contribution PRs unless the issue explicitly calls for release preparation. Publishing is handled by the repository's [npm Trusted Publishing workflow](./.github/workflows/publish.yml). A merged PR is not a published release. Follow the [release checklist](./RELEASE.md).

By contributing, you agree that your contribution is made available under the project's MIT license.
