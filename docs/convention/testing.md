# Testing

Use this file when adding or changing Vitest, Testing Library, or Playwright tests.

## Source layout

```text
src/**/<name>.test.ts(x)            # Vitest, next to the source file
src/test/loaderArgs.ts              # makeLoaderArgs() for calling a route loader in a test
src/test/fetchStub.ts               # strict fetch stub, response setup, and request recording
src/test/QueryClientWrapper.tsx     # render/renderHook wrapper with a fresh query client per mount
src/test/settleRouter.ts            # settleRouter(): wait in act() until a memory router's loaders finish
src/test/settleQueries.ts           # settleQueries(): wait in act() until a query client has no request in flight
src/test/settleWhen.ts              # settleWhen(): wait in act() until a condition holds, for a store with no settle helper
src/test/failOnConsole.ts           # Vitest setup: a test that logs console.error or console.warn fails
src/test/architecture/              # repo-wide checks (import aliases, ESLint/Stylelint config, clientLogger adoption)
src/test/playwright/                # Playwright helper logic that needs unit tests (credentials, live preflight)
src/shared/types/*.test-support.ts  # shared builders for API DTOs and client types
src/shared/api/test-utils.ts        # shared API test helpers (createMockResponse)
tests/<domain>/*.spec.ts            # mocked Playwright specs (auth, start, game, joined-game, player-profile, ...)
tests/preview/                      # production-build Playwright specs served via vite preview
tests/shared/                       # reusable Playwright fixtures, route mocks, seed spec
tests/harness/                      # self-tests for the tests/shared fixtures
tests/live/                         # specs against a real backend, plus preflight.setup.ts
docs/test-plans/*.md                # ticket and manual test plans
```

Rules:

- Use `*.test.ts` for pure logic, API, store, and non-JSX hooks; `*.test.tsx` for React
  components, JSX, and render-based hook tests.
- Put Playwright helper logic that needs a unit test in `src/test/playwright/` and import
  it from `tests/`; Vitest only collects `src/**/*.test.{ts,tsx}`.
- Do not create `__tests__` folders.
- Do not export test-only helpers from production barrels.

Rationale:

The Playwright `mocked` project runs `tests/**/*.spec.ts` and ignores `tests/shared/**`,
`tests/live/**`, and `tests/preview/**`. The `preview` project runs `tests/preview/**/*.spec.ts`
against the production build (`npm run build && npm run test:e2e:preview`) with service workers
blocked. The `live` project runs `tests/live/**/*.spec.ts` after `tests/live/preflight.setup.ts`.

## Vitest files

Rules:

- Declare `// @vitest-environment node` for pure logic, API contract, mapper, route, and
  store tests that do not need DOM APIs.
- Declare `// @vitest-environment jsdom` for React components, browser APIs, router
  behavior, and DOM-visible hooks.
- Rely on the Vite default `jsdom` environment only for test-infra and architecture checks
  where the environment is not part of the behavior.
- Use `describe()` and `it()`; no `test()` in Vitest files.
- Reset mocks in `beforeEach`. Use `afterEach` only for mandatory cleanup such as
  restoring spies or browser globals.
- A test fails when it logs `console.error` or `console.warn` (`src/test/failOnConsole.ts`),
  which catches unmatched routes, a missing `HydrateFallback`, key warnings and render errors.
  `clientLogger` lines pass, and so does React's "not wrapped in act(...)" warning, because it
  depends on CPU load. Fix the cause anyway: wait for async updates inside `act()` or
  `waitFor`, unmount with `cleanup()` before an `afterEach` resets a store the page reads,
  and give loader routes `hydrateFallbackElement` as `App.tsx` does. When a log is the
  behavior under test, replace the method with
  `vi.spyOn(console, "error").mockImplementation(() => {})` and assert the call. A spy
  without a mock implementation calls through, and the test still fails.

For API examples, read [`src/shared/api/get-game.test.ts`](../../src/shared/api/get-game.test.ts).
It uses `respondWith` to run each supplied `validate` schema against valid and malformed
payloads. A mocked resolved return value bypasses validation and cannot prove a schema.

## Testing Library

Rules:

- Query through `screen`, not through queries destructured from `render()`.
- Assert visible behavior, route changes, store state, or API calls at the public boundary.
- Do not use `screen.debug()` in committed tests.

## Mock boundaries

Rules:

- Pages, hooks, components, and workflows use the real API domain functions, `apiClient`,
  and response schemas. Install `createFetchStub()` with `vi.stubGlobal("fetch", stub.fetch)`.
  Define each method and path with `stub.respond()` and assert requests through
  `stub.requests`. An undefined request fails the test, even when the caller catches its error.
- API domain tests may spy on `apiClient` methods with `respondWith`. Use
  `createMockResponse` for `Response` objects.
- Use `createMemoryRouter` and `settleRouter` for routes with loaders. Use `MemoryRouter`
  otherwise. Assert the destination or rendered page.
- Before the first query, wait in `act()` for the page's async boundary: `settleRouter`
  for loaders and navigations, `settleQueries` for `useQuery` reads. A wait inside `act()`
  has only the test timeout, so a slow render under a busy CPU cannot run out a `findBy`.
- Spy on the real `clientLogger` object. Stub browser APIs at the boundary, including
  `Audio`, `FakeEventSource`, `Storage`, `scrollTo`, wake lock, clipboard, and timers.
- Use real components, hooks, stores, and third-party packages. Reset Nanostores through
  their exported reset actions and assert store state or rendered output.
- Do not use module mocking or spy on Nanostore atom `.set()` methods.

The fetch boundary exercises response validation and exposes the method, path, and body of
each request. A real router exercises navigation and route loaders.

## Test data

Rules:

- Use and extend the `src/shared/types/*.test-support.ts` builders before duplicating large
  backend response shapes inline.
- Keep page-specific fixtures inside the test file until they are reused.
- Do not import `*.test-support.ts` from production code.

## Async and timers

Rules:

- Use fake timers or injected schedulers for timer-driven unit behavior.
- Use controlled Playwright route delays only when the scenario depends on a pending
  network state.

## API tests

Rules:

- Test each public API function against valid and invalid response shapes.
- Assert validation errors for malformed response payloads.
- Assert request method, endpoint, body, and options when they are part of the contract.

## Playwright

Rules:

- Import `{ test, expect }` from `@playwright/test` only in `tests/live/`.
- Import `{ test, expect }` from `tests/shared/test.ts` in every spec outside
  `tests/live/`; its fixture fails the test on any `/api` request without a route mock.
- Mock every API request a mocked spec makes with the helpers in `tests/shared/`. Do not
  skip a spec for missing credentials or backend.
- Put scenarios that need a production build (such as Vite preload recovery) under
  `tests/preview/`; they run with `npm run build && npm run test:e2e:preview` against
  `vite preview` with service workers blocked and mocked `/api` routes.
- Put scenarios that need a real backend under `tests/live/`; they run with
  `npm run test:e2e:live`, behind a preflight that fails when credentials or the backend
  are missing.
- Navigate with paths relative to `baseURL`; do not hardcode a host or port.
- ESLint enforces the shared `test` import and relative URLs; `npm run typecheck` covers
  `tests/`, and `npm run knip` reports unused files and exports there.
- CI retries a failed spec twice to record a trace, but a spec that passes only on retry
  fails the run (`failOnFlakyTests`). Fix the race; do not raise timeouts.
- Use `page.locator()` only for generated markup, CSS-module checks, or layout checks that
  have no accessible target.
- Keep `// spec:` and `// seed:` comments when a spec is derived from a test plan.

## Coverage

`npm run coverage` fails below the thresholds in `vite.config.mts` (`test.coverage.thresholds`).
CI and `npm run validate:push` run it, so new code without tests fails the gate. Raise a
threshold when coverage grows; do not lower one.

Rules:

- Add Playwright coverage for cross-route flows, auth, responsive regressions, and
  browser-only behavior.
- Do not replace unit coverage with E2E coverage when the behavior is local and
  deterministic.

## Mutation testing

Coverage shows which lines the tests run, not whether a test fails when the code changes.
StrykerJS (`stryker.config.json`) changes production code and reruns the tests that cover
each change; a change that no test catches survives. It runs on demand only, because a full
run over `src/` takes over an hour. Run it on the source files whose tests you add or change:

```bash
npm run mutate -- --mutate src/shared/lib/player/profile.ts
```

Open `reports/mutation/mutation.html` and add assertions for the surviving mutants that
change behaviour the user can see. A survivor in log text or in an equivalent rewrite may stay.

## Verification

Run affected Vitest files and, for browser flows, the relevant mocked Playwright specs.
Run live specs when the change requires a real backend and credentials; report missing
prerequisites. Run coverage when changing coverage-sensitive logic or thresholds.
The full before-commit gate is defined once in `AGENTS.md`.
