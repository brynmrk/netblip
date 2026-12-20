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
