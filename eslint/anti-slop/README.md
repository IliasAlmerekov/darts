# anti-slop rules

Vendored from [dmmulroy/anti-slop](https://github.com/dmmulroy/anti-slop) at commit
`63dbb09f73438e550a6991dc6d778f979ffbf183` (2026-11-20), MIT license (see `LICENSE`).
The copy holds `src/` without its tests and without the Effect rules.

The rules are written for Oxlint. `eslintCompatPlugin` from `@oxlint/plugins` turns them into
an ESLint plugin, and Node runs the `.ts` files without a build step. Keep `@oxlint/plugins` at
an exact version.

These files are ours now: change a rule here when the project needs it, and record the change
below so an upstream update can be merged by hand.

## Local changes

- Exports that nothing imports are module-private, and the unused
  `isPopulatedObjectExpression` is deleted, so `knip` passes.
- `unsafeDirectValue` in `shared/dictionary-types.ts` falls back to `null` for an empty
  intersection, because `noUncheckedIndexedAccess` types `unsafeMembers[0]` as possibly undefined.
- Node positions come from `range` instead of Oxlint's `start` and `end`. ESLint nodes and
  comments have no `start` or `end`, so the comparisons in `require-safety-comment-for-type-assertion`,
  `no-widen-then-assert`, `no-reduce-accumulator-copy` and `shared/function-parameters.ts` were
  always false under ESLint.
- `shared/dictionary-types.ts` resolves interface declarations lexically via
  `visibleInterfaceDeclarations` in `shared/type-alias-resolution.ts` instead of indexing only
  top-level `program.body` interfaces, so local empty interfaces are caught and local nonempty
  interfaces shadowing a top-level empty interface are not misclassified.
