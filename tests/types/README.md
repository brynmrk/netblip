# Measurement declaration fixtures (#105)

Run from the repository root:

```sh
npm ci --prefix tests/types --ignore-scripts
npm run check --prefix tests/types
```

The private fixture locks TypeScript 5.9.3, the accepted minimum compiler in #104.
It imports the staged declaration using type-only imports and performs strict
no-emit checking with ES2022 libs, no DOM or Node ambient typings. Positive cases
and `@ts-expect-error` negative cases exercise the measurement contract; unused
error directives fail compilation. Do not execute this file. It is deliberately
not a node:test file. Native runtime tests, root dependencies and version remain
unchanged. Required package validation runs the fixture in CI.

The staged `src/measurement-types.d.ts` has no corresponding runtime subpath.
Do not expose it or add an incomplete root declaration. #106 completes history,
trends and the default export; #107 configures the root package type entry;
#108 adds actual packed-consumer resolution, both compiler pins, full module
resolution/host coverage, native AbortSignal assignability and emitted ESM smoke.
This fixture alone is not evidence of full TypeScript package compatibility.
