#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if command -v x-terminal-emulator >/dev/null 2>&1; then
  exec x-terminal-emulator -e bash -lc \
    "cd '$PROJECT_DIR' && npm run maps:update; status=\$?; echo; read -r -p 'Map update finished. Press Enter to close...' _; exit \$status"
fi

cd "$PROJECT_DIR"
exec npm run maps:update
