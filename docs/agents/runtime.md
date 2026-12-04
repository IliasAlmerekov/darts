# Local runtime

When most mocked specs fail on the login page, read `test-results/*/error-context.md`. A Vite
import error there means the dev server on :5173 runs stale `node_modules`; Playwright reuses
it. Run `docker compose -f compose.dev.yaml restart frontend`.

Locally the app runs as one Compose stack, the project `darts`: frontend on :5173, backend
nginx on :8001, php and mysql. Both repos' compose files carry `name: darts`, so any
`docker compose` command joins that stack; start it with `docker compose up -d` in the
workspace folder that holds both repos. The frontend container serves the main checkout.
In a worktree, `npm run test:e2e` starts its own Vite on :5174 for the run, so it tests the
worktree's code.

## Manual browser checks

A manual browser check, such as a look before a PR or a bug reproduction, uses the
`agent-browser` CLI; run `agent-browser skills get core` first for the commands. Keep it
headless, its default. Pass `--session <issue>` on every command: the default session is one
browser shared with every other agent on the machine. Run `agent-browser --session <issue> close`
when the check is done. The main checkout is on :5173. A worktree check runs
`npm run dev -- --port 5174` and stops that server afterwards. Tests stay in Playwright.
