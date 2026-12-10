#!/usr/bin/env bash
# Tests the Vite servers that playwright.config.ts and playwright.preview.config.ts pick:
# a main checkout may reuse :5173 for dev, a linked worktree starts its own on :5174 and
# never reuses one, and preview always starts fresh on :4173/:4174 without reusing a server.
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
  cp "$root/playwright.config.ts" "$root/playwright.preview.config.ts" "$1/"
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
  local dev_reuse=$5
  local got

  got=$(server "$dir" --project=mocked)
  [ "$got" = "http://localhost:$dev_port $dev_reuse" ] || fail "$label (--project=mocked) got '$got'"

  got=$(server "$dir" -g "login")
  [ "$got" = "http://localhost:$dev_port $dev_reuse" ] || fail "$label (-g login) got '$got'"

  got=$(server "$dir" --config=playwright.preview.config.ts --project=preview)
  [ "$got" = "http://localhost:$preview_port false" ] || fail "$label (preview --project=preview) got '$got'"

  got=$(server "$dir" --config=playwright.preview.config.ts -g "reloads once")
  [ "$got" = "http://localhost:$preview_port false" ] || fail "$label (preview -g reloads once) got '$got'"

  got=$(PLAYWRIGHT_BASE_URL="http://localhost:5174" server "$dir" --config=playwright.preview.config.ts --project=preview)
  [ "$got" = "http://localhost:$preview_port false" ] || fail "$label (PLAYWRIGHT_BASE_URL ignored by preview) got '$got'"

  got=$(PLAYWRIGHT_PREVIEW_BASE_URL="http://localhost:4199" server "$dir" --config=playwright.preview.config.ts --project=preview)
  [ "$got" = "http://localhost:4199 false" ] || fail "$label (PLAYWRIGHT_PREVIEW_BASE_URL) got '$got'"
}

git clone -q --shared "$root" "$tmp/main"
prepare "$tmp/main"
expected_reuse=$([ -n "${CI:-}" ] && echo false || echo true)
check_checkout "main checkout" "$tmp/main" 5173 4173 "$expected_reuse"

git -C "$tmp/main" worktree add -q --detach "$tmp/wt"
prepare "$tmp/wt"
check_checkout "linked worktree" "$tmp/wt" 5174 4174 false

echo "playwright port tests passed"
