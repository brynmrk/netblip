# Declaration fixtures (#105–106)

Run from the repository root:

```sh
npm ci --prefix tests/types --ignore-scripts
npm run check --prefix tests/types
```

The private fixture locks TypeScript 5.9.3, the accepted minimum compiler in #104.
Both compile-only files resolve the completed root declaration via the relative
`src/index.js` specifier using strict no-emit checking with ES2022 libs and no
DOM or Node ambient typings. The #105 measurement assertions and negative cases
are retained; #106 adds history, methodology, trends and named/default export
checks. Unused `@ts-expect-error` directives fail compilation. Do not execute
these files; they are not node:test files. Required package validation runs both.

Raw `loadHistory()` data is `Array<unknown>`: validate each entry with a
caller-owned validator before passing the resulting `HistoryEntry` array to
`computeTrends()`. A type assertion alone is not validation; malformed legacy
records can throw or produce invalid values. The fixture's declared predicate
illustrates the type boundary and is not a runtime validator. Empty/no comparable
records can yield null trends; optional quality aggregates contain nullable
metrics and signed deltas, not per-run status or direction. See
[accepted contract](../../docs/TYPESCRIPT_CONTRACT.md).

The root declaration re-exports the staged measurement module; that module has no
corresponding runtime subpath. No package metadata, runtime or root dependencies
change here. #107 configures explicit root package type exports and #108 validates
actual installed packed-consumer resolution, both compiler pins, full module
resolution/host coverage, real Node AbortSignal assignability and emitted ESM
smoke. This fixture alone is not evidence of full package compatibility.

## Packed-consumer matrix (#108)

The separate required matrix uses Ubuntu/Windows Node 24 compiler hosts and TypeScript 5.9.3/7.1.2. It installs a local candidate tarball in clean temporary consumers, reuses the accepted 72 assertions and 75 negative cases through bare imports, adds boundary cases, verifies the actual declaration files in the compiler program, rejects missing/any declarations, and separately checks real Node 18/24 AbortSignal typings in all three resolution modes. Emit Node16 and NodeNext consumers and execute under the matching Node 18/24 runtime; Bundler is type checking only. Compiler and Node typing tooling is independently locked and audited, never a NetBlip dependency. The original declaration-only fixture and all published baseline runtime checks remain intact. CI removes the dedicated temporary directory even on failure. The candidate still uses a local tarball; a separate required registry mode fetches the exact independently verified baseline tarball, verifies its SRI and runs the same strict matrix.

Tooling pins: TypeScript 5.9.3 and 7.1.2; @types/node 18.19.130 with undici-types 5.26.5, and @types/node 24.10.1 with undici-types 7.16.0. The native compiler's 21 platform dependencies are locked to 7.1.2. Locks were generated from the public registry by the temporary read-only lock-capture job [156168060286](https://github.com/brynmrk/netblip/actions/runs/50611306172/job/156168060286), which executed no package install hooks. Routine CI uses only committed locks and npm ci.

## Documentation checks (#109)

The typed matrix extracts five marked Markdown fences directly from README.md, docs/TYPESCRIPT_USAGE.md and docs/CONNECTION_QUALITY.md into each installed candidate consumer, plus a generated `satisfies NetblipConfig` fixture for the actual installed example JSON. It validates exact JSON/default parity via the installed runtime validator in an isolated subprocess (no network), then compiles all six sources under each pinned compiler, OS, Node typing pin and resolution mode: 24 documentation check groups and 4 example JSON validator checks per full workflow. Compile-only examples are not executed. Missing/duplicate named fences fail; no source aliases or compiler configuration changes. Existing bare/signal/emit/smoke/fault-injection checks remain separate and unchanged.

## Release candidate identity (#110)

The candidate archive and all three isolated consumers must match the checkout manifest name/version and both root lock version fields. The candidate is not pinned to the published version: a separately approved stable version bump must pass without moving the independently verified published comparison baseline. The readiness audit tested 0.4.0. The separately authorized release-preparation candidate is 0.5.0 and must pass the same full matrix, with all four candidate identity markers reporting netblip@0.5.0; the release was separately published and verified. The finalization PR advances the published pin to 0.5.0 and adds the independent registry-backed typed matrix without weakening candidate identity checks.
