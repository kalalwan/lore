#!/bin/sh
# Puts the `lore` command on your PATH. Install the local graphics renderer and link the CLI.
set -e
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "lore needs Node.js 20 or newer. Install it from https://nodejs.org or with 'brew install node', then run this again."
  exit 1
fi
major=$(node -p 'process.versions.node.split(".")[0]')
if [ "$major" -lt 20 ]; then
  echo "lore needs Node.js 20 or newer (you have $(node -v))."
  exit 1
fi
npm install --omit=dev --no-audit --no-fund
chmod +x bin/lore.js
if npm link >/dev/null 2>&1; then
  echo "Installed. Run lore setup for coding agent skills or lore demo for offline slides."
else
  echo "npm link needs permission here. Add this line to your ~/.zshrc instead:"
  echo "  alias lore='node $(pwd)/bin/lore.js'"
fi
