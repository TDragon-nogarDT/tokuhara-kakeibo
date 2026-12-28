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

# Published guarded releases are already integrated; never re-apply legacy transforms.
if grep -q 'function tkPayrollReleaseAllowed(' ../../index.html; then
 sandbox=$(find ../.. -maxdepth 1 -name 'payroll-sandbox-*.html' -type f)
 test -n "$sandbox"
 cmp "$tmp/sandbox.html" "$sandbox"
 node check-release-sandbox-browser.mjs ../.. "$driver" "$chrome"
 node check-history-anchors.mjs
 node check-guarded-migration.mjs
 exit 0
fi

node check-monthly-ui.mjs ../.. "$tmp/sandbox.html" "$driver" "$chrome"
node check-annual-ui.mjs ../.. "$tmp/sandbox.html" "$driver" "$chrome"

# Phases 7–9: build and test the integrated candidate, including both source
# and the staging transformation. Synthetic public client config only.
node check-legacy-release-boundary.mjs ../..
node check-annual-revision-ledger.mjs ../..
node check-monthly-detail-ledger.mjs ../..
node check-monthly-transport.mjs
node check-write-epoch-prototype.mjs
node check-history-anchors.mjs
node check-guarded-migration.mjs
version=v2026.12.24.PAYROLL-PDF-RC5
node build-release-candidate.mjs ../.. "$tmp/candidate" "$tmp/pdfjs-dist-6.5.438.tgz" "$tmp/esbuild-linux-x64-0.28.2.tgz" "$version"
node "$tmp/candidate/ci/check-release-suite.mjs" source "$tmp/candidate"
# Explicitly fictitious values, not recovered or real Firebase credentials.
STAGING_CLIENT_CONFIG='{"firebase":{"apiKey":"AIzaAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","authDomain":"tokuhara-kakeibo-staging.firebaseapp.com","databaseURL":"https://tokuhara-kakeibo-staging-default-rtdb.asia-southeast1.firebasedatabase.app","projectId":"tokuhara-kakeibo-staging","storageBucket":"tokuhara-kakeibo-staging.firebasestorage.app","messagingSenderId":"930014725370","appId":"1:930014725370:web:aaaaaaaaaaaaaaaa","measurementId":"G-TEST1234"},"recaptchaSiteKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}' node "$tmp/candidate/ci/build-staging.mjs" "$tmp/candidate" "$tmp/stage"
node "$tmp/candidate/ci/check-release-suite.mjs" staging "$tmp/stage/public"
node check-release-sandbox-browser.mjs "$tmp/candidate" "$driver" "$chrome"
node check-release-annual-ledger-browser.mjs "$tmp/candidate" "$tmp/stage/public" "$driver" "$chrome"
node check-release-monthly-ledger-browser.mjs "$tmp/candidate" "$tmp/stage/public" "$driver" "$chrome"
for test in check-expense-layout-browser check-integrated-ui-browser check-app-flow-browser; do
 node "$tmp/candidate/ci/$test.mjs" "$tmp/stage/public" "$driver" "$chrome"
done
node "$tmp/candidate/ci/check-staging-browser.mjs" "$tmp/stage/public" "$driver" "$chrome" "$version-STAGING"

# Guarded development package remains local-only, and is tested against the
# original app root with the generation/digest REST model. No public deploy.
node build-release-candidate.mjs ../.. "$tmp/guarded" "$tmp/pdfjs-dist-6.5.438.tgz" "$tmp/esbuild-linux-x64-0.28.2.tgz" v2026.12.24.PAYROLL-PDF-RC8 --guarded-development
node check-guarded-app-browser.mjs "$tmp/guarded" "$driver" "$chrome"
