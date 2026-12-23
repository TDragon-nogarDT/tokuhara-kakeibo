#!/usr/bin/env bash
set -euo pipefail
# Credential-free synthetic CI; downloaded build inputs are verified byte-for-byte
# before extraction or execution. Nothing is added to the app's public allowlist.
cd "$(dirname "$0")"
driver="${1:?Playwright module path required}"
chrome="${2:?Chromium executable required}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
npm pack pdfjs-dist@6.5.438 --ignore-scripts --silent --pack-destination "$tmp"
npm pack @esbuild/linux-x64@0.28.2 --ignore-scripts --silent --pack-destination "$tmp"
node build-isolated.mjs "$tmp/pdfjs-dist-6.5.438.tgz" "$tmp/esbuild-linux-x64-0.28.2.tgz" "$tmp/sandbox.html"
node build-isolated.mjs "$tmp/pdfjs-dist-6.5.438.tgz" "$tmp/esbuild-linux-x64-0.28.2.tgz" "$tmp/rebuilt.html"
cmp "$tmp/sandbox.html" "$tmp/rebuilt.html"
node build-isolated.mjs "$tmp/pdfjs-dist-6.5.438.tgz" "$tmp/esbuild-linux-x64-0.28.2.tgz" "$tmp/probe.html" --security-probe
node check-isolated-browser.mjs "$tmp/sandbox.html" "$driver" "$chrome" "$tmp/probe.html"

node check-monthly-ui.mjs ../.. "$tmp/sandbox.html" "$driver" "$chrome"
node check-annual-ui.mjs ../.. "$tmp/sandbox.html" "$driver" "$chrome"
