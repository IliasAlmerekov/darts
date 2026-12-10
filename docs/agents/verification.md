# Verification

How an agent proves a change in this repo. `implement` reads this file to pick and run the proof for each acceptance criterion; `pr` reads the manual checks.

## Checks

Commands that hold the code to the house style. `implement` runs Autofix, then Lint, on the changed files before every commit. They match `lint-staged` in `package.json`, which the pre-commit hook runs.

- **Autofix**: `npx prettier --write <files> && npx eslint --fix --max-warnings 0 <ts files>`; for CSS `npx stylelint --fix <css files>` first
- **Lint**: `npx eslint --max-warnings 0 <ts files> && npx prettier --check <files>`; for CSS `npx stylelint <css files>`
- **Typecheck**: `npm run typecheck`

## Tests

- **Location**: Vitest unit tests next to the code as `src/**/*.test.ts` and `src/**/*.test.tsx`; Playwright specs in `tests/` as `*.spec.ts` (see `tests/README.md`)
- **Single file**: `npx vitest run <path>`; a Playwright spec: `npx playwright test --project=mocked <path>`
- **Full suite**: `npm run validate:push` (the pre-push hook: build, lint, typecheck, knip, depcruise, secrets check, coverage, script tests), then `npm run test:e2e`, which CI runs as well
- **Red on base**: `npm run test:red-on-base` runs changed unit tests against the merge base of `HEAD` and `origin/main` by default
- **Property testing**: none installed

## Run

- **Start**: the main checkout is served by the shared Compose stack `darts`: `docker compose up -d` in the workspace folder that holds both repos. For manual browser checks in a worktree, start its Vite with `npm run dev -- --port 5174`. Stop that process before running Playwright: worktree Playwright starts its own server on :5174 and refuses to reuse one.
- **Ready when**: `curl -sf http://localhost:5173` (main checkout) or `http://localhost:5174` (worktree) answers; the backend answers `curl -sf http://localhost:8001/api/health`
- **Drive**: playwright. The mocked suite answers every `/api` request with a route mock from `tests/shared/`. A look at a real page runs agent-browser through `scripts/browser.sh --session <issue>` (see `docs/agents/runtime.md`).
- **URL or entry point**: `http://localhost:5173` (main checkout), `http://localhost:5174` (worktree)
- **Test login**: the mocked suite needs none. Against the real backend, use `PLAYWRIGHT_TEST_EMAIL` and `PLAYWRIGHT_TEST_PASSWORD` from the local `.env`; never write their values into a prompt, log, commit or issue.
- **Setup**: none. When the dev server on :5173 serves stale `node_modules`, run `docker compose -f compose.dev.yaml restart frontend`.
- **Logs**: `docker compose -p darts logs -f frontend`; a worktree Vite logs to its own terminal
- **Stop**: stop the worktree Vite process you started. Leave the shared `darts` stack running: other sessions use it.

## Manual checks

No check needs a human before merge. The agent runs these itself and records the result in the PR:

- After a change to `src/shared/api/` or to a flow that calls the backend: walk the changed scenario against the real `darts-backend` using the checkout containing the change. Use `npm run test:e2e:live` when a live spec covers that scenario; otherwise use agent-browser against that checkout's server.
- After a UI change: open the changed page with agent-browser and check the end state of each changed scenario.
