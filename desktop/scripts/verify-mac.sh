#!/bin/sh
# Check what Gatekeeper will check: signature, notarization ticket, assessment.
# Fails when there is nothing to check: an empty release/ must never pass as "verified".
set -eu
cd "$(dirname "$0")/.."
[ -d release ] || { echo "No release/ directory. Build first: npm run dist:mac:signed" >&2; exit 1; }
cd release
status=0
found=0
for app in mac*/*.app; do
  [ -d "$app" ] || continue
  found=$((found + 1))
  echo "== $app"
  codesign --verify --deep --strict --verbose=2 "$app" || status=1
  codesign -dv --verbose=2 "$app" 2>&1 | grep -E '^(Authority|TeamIdentifier|Runtime Version|flags)=' || true
  xcrun stapler validate "$app" || status=1
  spctl --assess --type execute --verbose=2 "$app" || status=1
done
if [ "$found" -eq 0 ]; then
  echo "Verification FAILED: no .app bundles found in $(pwd)/mac*/." >&2
  exit 1
fi
# Both architectures are shipped; a missing one means a partial build.
if [ -n "${VERIFY_MAC_EXPECTED_APPS:-}" ] && [ "$found" -ne "$VERIFY_MAC_EXPECTED_APPS" ]; then
  echo "Verification FAILED: found $found app bundle(s), expected $VERIFY_MAC_EXPECTED_APPS." >&2
  status=1
fi
if [ $status -eq 0 ]; then
  echo "All $found app(s) signed, notarized and accepted by Gatekeeper."
else
  echo "Verification FAILED." >&2
fi
exit $status
