# Security policy

## Supported versions

NetBlip is a pre-1.0 project. Security fixes are intended for the latest published stable release line, with fixes delivered in a subsequent release as appropriate. Older releases are not maintained separately.

| Version | Security maintenance |
| --- | --- |
| Latest published stable release | Supported |
| Older releases | Not separately supported |

Check [npm](https://www.npmjs.com/package/netblip) and [GitHub releases](https://github.com/brynmrk/netblip/releases) for the latest version. Reports affecting older versions are welcome, particularly if the issue also affects the current release.

## Reporting a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/brynmrk/netblip/security/advisories/new), or open the repository's Security tab and select the private reporting option. Do not open a public issue or pull request containing undisclosed vulnerability details.

Include, where available:

- Affected NetBlip versions, Node.js version and operating system.
- Affected CLI or library behavior, provider and relevant sanitized configuration.
- Reproduction steps or a minimal proof of concept.
- Expected versus observed behavior, potential impact and any known mitigation.

Remove secrets, access tokens, private endpoint URLs and sensitive network data. Avoid testing against systems or networks without authorization.

The maintainer will review reports as availability permits, coordinate remediation and disclosure through the private advisory, and publish an advisory or release when appropriate. No fixed response or remediation time is guaranteed. Please coordinate public disclosure through the private report.

For ordinary bugs and measurement discrepancies without a security impact, use the [public issue forms](https://github.com/brynmrk/netblip/issues/new/choose).

## Dependency security checks

CI audits the committed npm lockfile on pull requests and pushes to main using the public npm registry. The audit does not install dependencies or execute lifecycle scripts.

- `npm audit --audit-level=high` blocks high and critical findings across the full dependency tree.
- `npm audit --omit=dev --audit-level=moderate` blocks moderate, high and critical runtime findings.

Both reports are visible in CI logs, including findings below the blocking thresholds. Registry or audit execution errors fail the required check; retry transient failures rather than bypassing the check. Review lower-severity alerts through Dependabot and track remediation separately. A passing audit does not establish the absence of vulnerabilities.
