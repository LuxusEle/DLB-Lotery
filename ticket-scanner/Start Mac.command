#!/bin/sh
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.volta/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  for binary in "$HOME"/.nvm/versions/node/*/bin/node; do
    if [ -x "$binary" ]; then export PATH="$(dirname "$binary"):$PATH"; fi
  done
fi
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then
  echo "Install Node.js 22 or newer from https://nodejs.org/ and start this demo again."
  printf "Press Return to close "
  read -r reply
  exit 1
fi
exec node demo/server.js --open
