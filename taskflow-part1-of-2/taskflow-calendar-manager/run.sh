#!/usr/bin/env bash
# One-command launcher:  bash run.sh
# - picks a new-enough Node.js (20.19+), using nvm if your default is too old
# - installs dependencies the first time
# - builds the UI and serves UI + API on http://localhost:4000 (local calendar mode, no credentials needed)
# Optional: cp server/.env.example server/.env to add Google or Anthropic keys.
set -e
cd "$(dirname "$0")"

node_ok() { command -v node >/dev/null && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit((a>20||(a===20&&b>=19))?0:1)'; }

if ! node_ok; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1
  if command -v nvm >/dev/null; then nvm install 22 >/dev/null 2>&1 || true; nvm use 22 >/dev/null 2>&1 || true; fi
fi
if ! node_ok; then
  echo "Node.js 20.19+ (22 recommended) is required. Current: $(node -v 2>/dev/null || echo none)."
  echo "Install it from https://nodejs.org or with nvm, then run: bash run.sh"
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "Installing dependencies (first run only)…"
  npm install
fi

[ -f server/.env ] || echo "ℹ️  No server/.env found - starting in LOCAL CALENDAR mode. (cp server/.env.example server/.env to add keys)"

npm start
