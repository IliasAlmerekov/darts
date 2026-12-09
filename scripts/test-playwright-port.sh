#!/usr/bin/env bash
# Tests the Vite server that playwright.config.ts picks: a main checkout may reuse :5173/:4173,
# a linked worktree starts its own on :5174/:4174 and never reuses one. Both cases run in a
# temporary clone, so the test works from the main checkout and from a worktree.
set -euo pipefail
# A git hook (pre-push in a worktree) exports GIT_DIR and friends; unset them so every git
# call below works on the temporary clone, never on the repository under test.
unset $(git rev-parse --local-env-vars)

root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
unset PLAYWRIGHT_BASE_URL
unset PLAYWRIGHT_PREVIEW_BASE_URL
mkdir -p "$tmp/bin"
# Keep the config test runnable with only the documented Node.js toolchain.
printf '#!/bin/sh\necho "unexpected standalone jq dependency" >&2\nexit 127\n' > "$tmp/bin/jq"
chmod +x "$tmp/bin/jq"
export PATH="$tmp/bin:$PATH"

fail() { echo "test-playwright-port: $*" >&2; exit 1; }
prepare() {
  cp "$root/playwright.config.ts" "$1/"
  ln -s "$root/node_modules" "$1/node_modules"
}
server() {
  local dir=$1
  shift
  (cd "$dir" && npx playwright test --list "$@" --reporter=json 2>/dev/null) |
    node -e 'const fs = require("node:fs");
      const { webServer } = JSON.parse(fs.readFileSync(0, "utf8")).config;
      if (!webServer || Array.isArray(webServer)) {
        process.exit(2);
      }
      console.log(`${webServer.url} ${webServer.reuseExistingServer}`);'
}

check_checkout() {
  local label=$1
  local dir=$2
  local dev_port=$3
  local preview_port=$4
  local reuse=$5
  local got

  got=$(server "$dir" --project=mocked)
  [ "$got" = "http://localhost:$dev_port $reuse" ] || fail "$label (--project=mocked) got '$got'"

  got=$(server "$dir" -g "login")
  [ "$got" = "http://localhost:$dev_port $reuse" ] || fail "$label (-g login) got '$got'"

  got=$(server "$dir" --project=preview)
  [ "$got" = "http://localhost:$preview_port $reuse" ] || fail "$label (--project=preview) got '$got'"

  got=$(server "$dir" tests/preview/stale-chunk-reload.spec.ts)
  [ "$got" = "http://localhost:$preview_port $reuse" ] || fail "$label (preview spec path) got '$got'"

  got=$(PLAYWRIGHT_BASE_URL="http://localhost:5174" server "$dir" --project=preview)
  [ "$got" = "http://localhost:$preview_port $reuse" ] || fail "$label (PLAYWRIGHT_BASE_URL ignored by preview) got '$got'"

  got=$(PLAYWRIGHT_PREVIEW_BASE_URL="http://localhost:4199" server "$dir" --project=preview)
  [ "$got" = "http://localhost:4199 $reuse" ] || fail "$label (PLAYWRIGHT_PREVIEW_BASE_URL) got '$got'"
}

git clone -q --shared "$root" "$tmp/main"
prepare "$tmp/main"
expected_reuse=$([ -n "${CI:-}" ] && echo false || echo true)
check_checkout "main checkout" "$tmp/main" 5173 4173 "$expected_reuse"

git -C "$tmp/main" worktree add -q --detach "$tmp/wt"
prepare "$tmp/wt"
check_checkout "linked worktree" "$tmp/wt" 5174 4174 false

echo "playwright port tests passed"
