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

A manual browser check, such as a look before a PR or a bug reproduction, runs agent-browser
in the `browser` service of the stack through `scripts/browser.sh`, which takes the same
arguments as the `agent-browser` CLI. Run `scripts/browser.sh skills get core` first for the
commands. The service pins agent-browser and Chrome in `compose.dev.yaml`, so every machine
runs the same versions; after a pull that changes them, run `docker compose up -d --build browser`
in the workspace folder.

Pass `--session <issue>` on every command: the default session is one browser shared with
every other agent on the machine. Run `scripts/browser.sh --session <issue> close` when the
check is done. The service uses host networking, so Chrome opens the main checkout on
`http://localhost:5173`. Docker Desktop supports host networking from 4.34 on, after
Settings > Resources > Network > Enable host networking, and not with Enhanced Container
Isolation; without it Chrome in the container cannot reach `localhost`. A worktree check
runs `npm run dev -- --port 5174` and stops that server afterwards. Screenshots stay in the
container; copy one out with `docker compose -p darts cp browser:<path> <host path>`. Tests
stay in Playwright.
