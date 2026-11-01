#!/usr/bin/env bash
# CallMint M2-c: start the PRIVATE backend on this phone (Termux). Run with:  bash scripts/start-phone.sh
# - Default is the FAKE provider: no AI, no network, no cost.
# - Real SinoRouter AI needs you to type LIVE and then your key (hidden). The key is never saved to a file.
set -euo pipefail
set +o history 2>/dev/null || true
cd "$(dirname "$0")/.."
command -v node >/dev/null 2>&1 || { echo "Node.js is not installed. In Termux run:  pkg install nodejs"; exit 1; }
[ -f dist/callmint-builder-m2.html ] || { echo "Editor page is missing: dist/callmint-builder-m2.html"; exit 1; }

echo "CallMint M2-c private backend"
echo "  1) Fake provider - no AI, no cost (default)"
echo "  2) SinoRouter real AI - uses credits"
read -r -p "Choose 1 or 2 [1]: " choice || choice=1

if [ "${choice:-1}" = "2" ]; then
  read -r -p "Type LIVE (capital letters) to allow real, paid AI calls: " confirm || confirm=""
  [ "$confirm" = "LIVE" ] || { echo "Not confirmed. Nothing started."; exit 1; }
  read -rs -p "Paste your SinoRouter API key (it stays hidden), then press Enter: " key || key=""
  echo
  [ -n "$key" ] || { echo "No key entered. Nothing started."; exit 1; }
  echo "Starting with REAL AI. Stop any time with Ctrl+C. Then check your SinoRouter dashboard."
  # exec replaces this script with Node, so the key does not stay in the shell. Node removes it from its environment after reading it.
  AI_PROVIDER=sinorouter SINOROUTER_LIVE=on SINOROUTER_API_KEY="$key" exec node backend/server.mjs
fi
AI_PROVIDER=fake exec node backend/server.mjs
