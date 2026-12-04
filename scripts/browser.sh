#!/usr/bin/env bash
# Runs agent-browser inside the `browser` service of the local Compose stack `darts`.
# Usage: scripts/browser.sh --session <name> <agent-browser command...>
set -euo pipefail
exec docker compose -p darts exec -T browser agent-browser "$@"
