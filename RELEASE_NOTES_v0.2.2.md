# NetBlip v0.2.2

This release focuses on measurement correctness, bounded network operations, and dependable CLI configuration.

## Fixes

- Reject HTTP 413 and other unsuccessful upload responses instead of reporting inflated Mbps. (#2)
- Exclude failed HTTP latency probes from RTT statistics and fail if all probes fail. (#3)
- Bound provider, latency, download and upload stages with configurable timeouts and `AbortSignal` cancellation. (#5)
- Validate provider configuration, sample counts, upload sizes, timeouts, and URL overrides before starting a measurement. (#6)
- Respect `saveHistory` in config files and environment variables when `--save` is omitted. (#7)
- Honor the effective history path for CLI history, clear and watch operations; clearing an absent file succeeds. (#8)
- Verify one-byte Netflix CDN Range requests, reject malformed/ignored ranges, and fall back to Cloudflare if no valid CDN target is found. (#10)

## Defaults and compatibility

- Provider discovery and latency: **15-second** stage deadlines.
- Download and upload: **60-second** stage deadlines.
- Maximum latency samples: **100**; maximum upload size: **100 MiB**.
- Existing output fields remain unchanged; malformed config now produces a validation error.
- Still **zero runtime dependencies**.
- CI runs Jest on Node.js 22.

## Outstanding work

- Fast.com token refresh and fallback improvements: #9.
- Node.js 18 crypto compatibility and separate measurement commands: #1.
- Adaptive multi-stream measurement and provider-comparable benchmarks are planned for a later minor release.
