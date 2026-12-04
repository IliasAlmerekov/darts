# TypeScript

Rules for TypeScript code. Check them against `src` before changing.

## Compiler flags

`tsconfig.json` enables `strict`, `noUnusedLocals`, `noUnusedParameters`,
`noFallthroughCasesInSwitch`, `noImplicitReturns`, `noImplicitOverride`,
`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `verbatimModuleSyntax`, and sets
`allowUnreachableCode` and `allowUnusedLabels` to `false`. Keep them all. Three of them change
how code is written:

- `noUncheckedIndexedAccess`: index access yields `T | undefined`; narrow before use.
- `exactOptionalPropertyTypes`: `foo?: string` is not `foo: string | undefined`; omit the
  key instead of assigning `undefined`.
- `verbatimModuleSyntax`: import a type-only name with `import type` or an inline `type`
  modifier.

## Forbidden

- `any` (`@typescript-eslint/no-explicit-any: error`)
- `@ts-ignore`, `@ts-nocheck`, `@ts-expect-error`
- non-null assertions (`value!.prop`)
- `as X as Y`
- A type assertion without a `// SAFETY:` comment (see `as` casts below)
- `as unknown` in production code; replace it with runtime validation (test files may use
  it to build mocks)
- bare `JSX.Element`; `@types/react` 19 has no global `JSX` namespace, so use
  `React.JSX.Element`
- `React.FC` / `React.FunctionComponent`
- `Dispatch<SetStateAction<T>>` in public interfaces; use `(value: T) => void`
- `I`-prefixed interfaces (`IGameState`); the ESLint `naming-convention` rule rejects them
- `Array<string>` for a domain whose members are known; use a literal union
- `eslint-disable` and other ESLint config comments. ESLint ignores them (`noInlineConfig`) and
  `npm run eslint` fails on the warning. A real exception goes in `eslint.config.mjs`, scoped
  to its files and with a comment that says why

## Required

- All exported functions have explicit return types. The query factories in
  `src/shared/query/*.queries.ts` are the exception: `queryOptions()` infers the typed key.
- All exported components return `React.JSX.Element` / `React.JSX.Element | null`.
- Async inner functions (including in `useEffect`) have explicit return types.
- Do not guard against a value the types rule out (`x ?? []` on a schema field with a
  default, `?.` on a non-null value). After an `await`, read a flag that another callback can
  change through a function (`isAborted(signal)` from `@/lib/abort`, `isDisposed()`):
  TypeScript keeps the narrowing from before the `await`.

## `as` casts -- when allowed

Prefer narrowing and schema inference. Use an assertion only for a verified boundary
inference gap that TypeScript cannot express. The line before the assertion's statement is a
`// SAFETY:` comment that names the runtime evidence, such as
`// SAFETY: callConfigSchema checked that validate is a Valibot schema.` An assertion never
replaces API schema validation. `as const` needs no comment.

## Parsing untyped input

Untyped input is parsed once, where it enters the app, and code after that works with
named types. API responses have a Valibot schema in their `src/shared/api/` domain file
(see `api.md`); `apiClient` calls pass `validate: <Valibot schema>`, and the result type is
inferred from it.

- Other untyped input (session storage, `location.state`, an SSE message, an `ApiError`
  body) is parsed with a Valibot schema too: `v.safeParse`, `v.is` or `v.parse`. There are
  no hand-written `typeof` guards and no `isRecord` helper.
- A value TypeScript already types needs no runtime check: compare a `number | undefined`
  field with `undefined`, not with `typeof`.
- A JSON value without a schema yet is a `JsonValue` (`src/shared/api/types.ts`), not
  `unknown` or `Record<string, unknown>`.
- A parameter is `unknown` only when it holds a caught error, and then it is named `cause`.
- `location.state` goes through `parseLocationState(location, schema)` from
  `src/shared/lib/router/locationState.ts`, with a page-local Valibot schema. Never cast
  `location.state` with `as`.

## Naming

- `interface` for object shapes, except API response types: they are
  `type XResponse = v.InferOutput<typeof xResponseSchema>`.
- Component props are local `FooProps` interfaces.
- No `.types.ts` files.
- No `export type Alias = ExistingType` aliases that add no meaning.
- DTO suffixes: `Response` for responses, `Request` / `Payload` for requests. The `Dto`
  suffix is not used in type names; it appears only in comments that cite a backend
  contract name (`/** Contract \`GameResponseDto\`. \*/`).

## Environment variables

Declare every env var in `src/vite-env.d.ts` (`ImportMetaEnv`) and read it directly via
`import.meta.env`, with no `as string | undefined` casts.

## Numeric inputs

Validate `Number(...)` and `parseInt(..., 10)` results before use.

- Route params: validate the numeric conversion and accept `0` when valid. A game id in an
  admin route goes through `parseRouteGameId`, which accepts positive safe integers only
  ([ADR 0004](../adr/0004-tablet-game-from-server.md)).
- Check numbers with `value !== undefined` / `value !== null`, not truthiness, so `0`
  survives.
- `??` defaults only for constant fallbacks with explicit meaning; missing domain data
  flows as an error or loading state.

## Verification

`npm run typecheck` and `npm run eslint` check these rules. Next to the `typescript-eslint`
rules (`no-explicit-any`, `no-non-null-assertion`, `ban-ts-comment`), the local rules in
`eslint/conventions.mjs` reject `as unknown`, bare `JSX.Element`, `React.FC` and
`Dispatch<SetStateAction>` in production code. The vendored anti-slop rules
(`eslint/anti-slop/`) check production and test code: chained type assertions
(`no-chained-type-assertions`), an assertion without `SAFETY:`, `typeof` narrowing, `unknown`
and `object` parameters and returns, `Record<string, unknown>`, conditional empty-object
spreads, `Reflect.get` and `Reflect.apply`, a filter and a map over the same array, and symbol
names with `shape`. Each message names the fix.
`require-readable-spacing` wants a blank line around functions, types, multi-line
declarations, blocks and control statements; `eslint --fix` inserts it.
The `typescript-eslint` `strictTypeChecked` rules run as errors as well, plus
`explicit-module-boundary-types`. Among them: `no-unnecessary-condition` rejects checks the
types make dead, `no-deprecated` rejects deprecated APIs, `no-confusing-void-expression` wants
braces around an arrow that returns a void call, and `restrict-plus-operands` rejects
`number + string`. `eslint.config.mjs` notes each exception next to it.
